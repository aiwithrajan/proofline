import {
  computeBibliographicMatch,
  normalizeDoi,
  reconstructOpenAlexAbstract,
} from "./deterministic";
import type {
  CounterEvidenceItem,
  EvidenceSource,
  ExtractedCitation,
} from "./types";

const CONTACT_EMAIL =
  process.env.SCHOLARLY_CONTACT_EMAIL?.trim() || "proofline-demo@example.com";
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY?.trim() || "";
const USER_AGENT = `Proofline/0.1 (SLAY-HACKS-2026; mailto:${CONTACT_EMAIL})`;
const REQUEST_TIMEOUT_MS = 8500;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T): T {
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

function stripTags(input: string | undefined | null): string {
  if (!input) return "";
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, application/atom+xml, text/xml;q=0.9",
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

interface OpenAlexWork {
  id?: string;
  title?: string;
  display_name?: string;
  publication_year?: number;
  doi?: string;
  is_retracted?: boolean;
  cited_by_count?: number;
  authorships?: Array<{ author?: { display_name?: string } }>;
  primary_location?: {
    landing_page_url?: string;
    source?: { display_name?: string };
  };
  abstract_inverted_index?: Record<string, number[]> | null;
}

function mapOpenAlexWork(
  work: OpenAlexWork,
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): EvidenceSource {
  const title = (work.display_name || work.title || "Untitled work").trim();
  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim())
    .filter((n): n is string => Boolean(n));
  const doi = normalizeDoi(work.doi) ?? null;
  const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);
  const year = typeof work.publication_year === "number" ? work.publication_year : null;

  return {
    sourceApi: "openalex",
    id: work.id ?? doi ?? title,
    title,
    authors,
    year,
    venue: work.primary_location?.source?.display_name ?? null,
    doi,
    url: work.primary_location?.landing_page_url ?? (doi ? `https://doi.org/${doi}` : work.id ?? null),
    abstract,
    isRetracted: Boolean(work.is_retracted || /^retracted:/i.test(title)),
    retractionNotice:
      work.is_retracted || /^retracted:/i.test(title)
        ? "OpenAlex flags this work as retracted."
        : undefined,
    citedByCount: typeof work.cited_by_count === "number" ? work.cited_by_count : null,
    match: computeBibliographicMatch(citation, searchQuery, {
      title,
      authors,
      year,
      doi,
    }),
  };
}

interface CrossRefWork {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string; name?: string }>;
  abstract?: string;
  "container-title"?: string[];
  "is-referenced-by-count"?: number;
  URL?: string;
  published?: { "date-parts"?: number[][] };
  issued?: { "date-parts"?: number[][] };
  "update-to"?: Array<{ type?: string; label?: string; DOI?: string }>;
  relation?: Record<string, Array<{ id?: string; "id-type"?: string }>>;
}

function mapCrossRefWork(
  item: CrossRefWork,
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): EvidenceSource {
  const title = stripTags(item.title?.[0]) || "Untitled work";
  const authors = (item.author ?? [])
    .map((a) => (a.name ? a.name : [a.given, a.family].filter(Boolean).join(" ")).trim())
    .filter(Boolean);
  const doi = normalizeDoi(item.DOI) ?? null;
  const yearRaw =
    item.published?.["date-parts"]?.[0]?.[0] ??
    item.issued?.["date-parts"]?.[0]?.[0];
  const year = typeof yearRaw === "number" ? yearRaw : null;

  const updates = item["update-to"] ?? [];
  const retractionUpdate = updates.find(
    (u) =>
      /retract/i.test(u.type ?? "") || /retract/i.test(u.label ?? ""),
  );
  const hasRetractedByRelation = Boolean(
    item.relation?.["is-retracted-by"]?.length,
  );
  const isRetracted = Boolean(
    retractionUpdate || hasRetractedByRelation || /^retracted:/i.test(title),
  );

  return {
    sourceApi: "crossref",
    id: doi ?? title,
    title,
    authors,
    year,
    venue: item["container-title"]?.[0] ?? null,
    doi,
    url: item.URL ?? (doi ? `https://doi.org/${doi}` : null),
    abstract: stripTags(item.abstract),
    isRetracted,
    retractionNotice: isRetracted
      ? "CrossRef metadata records a retraction notice for this DOI."
      : undefined,
    citedByCount:
      typeof item["is-referenced-by-count"] === "number"
        ? item["is-referenced-by-count"]
        : null,
    match: computeBibliographicMatch(citation, searchQuery, {
      title,
      authors,
      year,
      doi,
    }),
  };
}

/**
 * Minimal, safe parser for arXiv Atom XML feeds.
 */
export function parseArxivAtom(
  xml: string,
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): EvidenceSource[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  const results: EvidenceSource[] = [];

  for (const entry of entries) {
    const idMatch = entry.match(/<id>([\s\S]*?)<\/id>/i);
    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
    const summaryMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/i);
    const publishedMatch = entry.match(/<published>(\d{4})-/i);
    const doiMatch = entry.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/i);
    const authorMatches = Array.from(
      entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/gi),
    );

    const title = stripTags(titleMatch?.[1] ?? "");
    if (!title) continue;
    const authors = authorMatches.map((m) => stripTags(m[1])).filter(Boolean);
    const year = publishedMatch ? Number(publishedMatch[1]) : null;
    const rawId = stripTags(idMatch?.[1] ?? "");
    const doi = normalizeDoi(stripTags(doiMatch?.[1] ?? "")) ?? null;
    const abstract = stripTags(summaryMatch?.[1] ?? "");

    results.push({
      sourceApi: "arxiv",
      id: rawId || title,
      title,
      authors,
      year,
      venue: "arXiv preprint",
      doi,
      url: rawId || null,
      abstract,
      isRetracted: /retracted|withdrawn/i.test(title),
      citedByCount: null,
      match: computeBibliographicMatch(citation, searchQuery, {
        title,
        authors,
        year,
        doi,
      }),
    });
  }

  return results;
}

function openAlexUrl(pathAndQuery: string): string {
  const sep = pathAndQuery.includes("?") ? "&" : "?";
  const keyParam = OPENALEX_API_KEY
    ? `&api_key=${encodeURIComponent(OPENALEX_API_KEY)}`
    : "";
  return `https://api.openalex.org${pathAndQuery}${sep}mailto=${encodeURIComponent(CONTACT_EMAIL)}${keyParam}`;
}

async function lookupOpenAlexByDoi(
  doi: string,
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): Promise<EvidenceSource | null> {
  const key = `oa:doi:${doi}`;
  const cached = getCached<OpenAlexWork | null>(key);
  if (cached !== undefined) {
    return cached ? mapOpenAlexWork(cached, citation, searchQuery) : null;
  }
  try {
    const res = await fetchWithTimeout(
      openAlexUrl(
        `/works/https://doi.org/${encodeURIComponent(doi)}?select=id,title,display_name,publication_year,doi,is_retracted,cited_by_count,authorships,primary_location,abstract_inverted_index`,
      ),
    );
    if (!res.ok) {
      if (res.status === 404) setCached(key, null);
      return null;
    }
    const data = (await res.json()) as OpenAlexWork;
    setCached(key, data);
    return mapOpenAlexWork(data, citation, searchQuery);
  } catch {
    return null;
  }
}

async function lookupCrossRefByDoi(
  doi: string,
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): Promise<EvidenceSource | null> {
  const key = `cr:doi:${doi}`;
  const cached = getCached<CrossRefWork | null>(key);
  if (cached !== undefined) {
    return cached ? mapCrossRefWork(cached, citation, searchQuery) : null;
  }
  try {
    const res = await fetchWithTimeout(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=${encodeURIComponent(CONTACT_EMAIL)}`,
    );
    if (!res.ok) {
      if (res.status === 404) setCached(key, null);
      return null;
    }
    const json = (await res.json()) as { message?: CrossRefWork };
    const work = json.message ?? null;
    setCached(key, work);
    return work ? mapCrossRefWork(work, citation, searchQuery) : null;
  } catch {
    return null;
  }
}

async function searchOpenAlex(
  query: string,
  citation: ExtractedCitation | undefined,
  perPage = 5,
): Promise<EvidenceSource[]> {
  const key = `oa:q:${query.toLowerCase()}:${perPage}`;
  const cached = getCached<OpenAlexWork[]>(key);
  if (cached) {
    return cached.map((w) => mapOpenAlexWork(w, citation, query));
  }
  try {
    const res = await fetchWithTimeout(
      openAlexUrl(
        `/works?search=${encodeURIComponent(query)}&per-page=${perPage}&select=id,title,display_name,publication_year,doi,is_retracted,cited_by_count,authorships,primary_location,abstract_inverted_index`,
      ),
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: OpenAlexWork[] };
    const list = data.results ?? [];
    setCached(key, list);
    return list.map((w) => mapOpenAlexWork(w, citation, query));
  } catch {
    return [];
  }
}

async function searchCrossRef(
  query: string,
  citation: ExtractedCitation | undefined,
  rows = 4,
): Promise<EvidenceSource[]> {
  const key = `cr:q:${query.toLowerCase()}:${rows}`;
  const cached = getCached<CrossRefWork[]>(key);
  if (cached) {
    return cached.map((w) => mapCrossRefWork(w, citation, query));
  }
  try {
    const res = await fetchWithTimeout(
      `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${rows}&mailto=${encodeURIComponent(CONTACT_EMAIL)}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { message?: { items?: CrossRefWork[] } };
    const list = data.message?.items ?? [];
    setCached(key, list);
    return list.map((w) => mapCrossRefWork(w, citation, query));
  } catch {
    return [];
  }
}

async function searchArxiv(
  query: string,
  citation: ExtractedCitation | undefined,
  maxResults = 3,
): Promise<EvidenceSource[]> {
  const key = `ax:q:${query.toLowerCase()}:${maxResults}`;
  const cached = getCached<string>(key);
  if (cached) {
    return parseArxivAtom(cached, citation, query);
  }
  try {
    const cleaned = query.replace(/[^\w\s-]/g, " ").trim().split(/\s+/).slice(0, 8).join("+AND+");
    if (!cleaned) return [];
    const res = await fetchWithTimeout(
      `https://export.arxiv.org/api/query?search_query=all:${cleaned}&max_results=${maxResults}&sortBy=relevance`,
    );
    if (!res.ok) return [];
    const xml = await res.text();
    setCached(key, xml);
    return parseArxivAtom(xml, citation, query);
  } catch {
    return [];
  }
}

export interface RetrievalOutcome {
  bestSource: EvidenceSource | null;
  candidatesChecked: number;
  apisQueried: Array<"openalex" | "crossref" | "arxiv">;
  doiLookupFailed: boolean;
}

/**
 * Merges two records for the same DOI (e.g. OpenAlex abstract + CrossRef retraction flag).
 */
function mergeBestCandidate(candidates: EvidenceSource[]): EvidenceSource | null {
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const scoreDiff = b.match.compositeScore - a.match.compositeScore;
    if (Math.abs(scoreDiff) > 0.04) return scoreDiff;
    // Prefer candidates with abstracts & retraction metadata
    const aRich = (a.abstract.length > 80 ? 2 : 0) + (a.isRetracted ? 1 : 0);
    const bRich = (b.abstract.length > 80 ? 2 : 0) + (b.isRetracted ? 1 : 0);
    return bRich - aRich;
  });

  const top = { ...sorted[0] };
  if (top.doi) {
    const sameDoi = sorted.filter((c) => c.doi === top.doi);
    for (const peer of sameDoi) {
      if (!top.abstract && peer.abstract) top.abstract = peer.abstract;
      if (peer.isRetracted && !top.isRetracted) {
        top.isRetracted = true;
        top.retractionNotice = peer.retractionNotice;
      }
      if (top.citedByCount === null && peer.citedByCount !== null) {
        top.citedByCount = peer.citedByCount;
      }
      if (!top.venue && peer.venue) top.venue = peer.venue;
    }
  }
  return top;
}

/**
 * Queries OpenAlex, CrossRef, and arXiv concurrently to locate and verify
 * the scholarly source backing a claim or explicit citation.
 */
export async function retrieveEvidence(
  citation: ExtractedCitation | undefined,
  searchQuery: string,
): Promise<RetrievalOutcome> {
  const apisQueried: Array<"openalex" | "crossref" | "arxiv"> = [];
  const doi = normalizeDoi(citation?.doi);

  // Fast exact DOI path first
  if (doi) {
    apisQueried.push("openalex", "crossref");
    const [oaDoi, crDoi] = await Promise.all([
      lookupOpenAlexByDoi(doi, citation, searchQuery),
      lookupCrossRefByDoi(doi, citation, searchQuery),
    ]);
    const hits = [oaDoi, crDoi].filter((x): x is EvidenceSource => x !== null);
    if (hits.length > 0) {
      return {
        bestSource: mergeBestCandidate(hits),
        candidatesChecked: hits.length,
        apisQueried,
        doiLookupFailed: false,
      };
    }
    return {
      bestSource: null,
      candidatesChecked: 0,
      apisQueried,
      doiLookupFailed: true,
    };
  }

  // Bibliographic search path across all three open indexes
  apisQueried.push("openalex", "crossref", "arxiv");
  const queryParts: string[] = [];
  if (citation?.titleGuess) queryParts.push(citation.titleGuess);
  if (citation?.authors?.length) queryParts.push(citation.authors[0]);
  if (citation?.year) queryParts.push(String(citation.year));
  const fullQuery =
    queryParts.length > 0 ? `${queryParts.join(" ")} ${searchQuery}`.trim() : searchQuery;
  const trimmedQuery = fullQuery.split(/\s+/).slice(0, 14).join(" ");

  const [oaHits, crHits, axHits] = await Promise.all([
    searchOpenAlex(trimmedQuery, citation, 5),
    searchCrossRef(trimmedQuery, citation, 4),
    searchArxiv(searchQuery || trimmedQuery, citation, 3),
  ]);

  const all = [...oaHits, ...crHits, ...axHits];
  const best = mergeBestCandidate(all);

  // If the best candidate is extremely weak and we have no DOI, treat as null match
  if (best && best.match.compositeScore < 0.2 && !best.isRetracted) {
    return {
      bestSource: null,
      candidatesChecked: all.length,
      apisQueried,
      doiLookupFailed: false,
    };
  }

  return {
    bestSource: best,
    candidatesChecked: all.length,
    apisQueried,
    doiLookupFailed: false,
  };
}

/**
 * Searches OpenAlex for newer systematic reviews or follow-up papers
 * relevant to a claim's topic.
 */
export async function findCounterEvidence(
  topicQuery: string,
  excludeDoi: string | null,
  minYear: number | null,
): Promise<CounterEvidenceItem[]> {
  try {
    const yearFilter = minYear && minYear >= 1990 ? `&filter=publication_year:>=${minYear}` : "";
    const q = `${topicQuery.split(/\s+/).slice(0, 8).join(" ")} meta-analysis OR systematic review OR limitations`;
    const res = await fetchWithTimeout(
      openAlexUrl(
        `/works?search=${encodeURIComponent(q)}${yearFilter}&sort=cited_by_count:desc&per-page=4&select=id,title,display_name,publication_year,doi,cited_by_count,authorships,primary_location,abstract_inverted_index`,
      ),
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: OpenAlexWork[] };
    const items: CounterEvidenceItem[] = [];
    for (const w of data.results ?? []) {
      const doi = normalizeDoi(w.doi) ?? null;
      if (excludeDoi && doi && doi === excludeDoi) continue;
      const title = (w.display_name || w.title || "").trim();
      if (!title) continue;
      const abstract = reconstructOpenAlexAbstract(w.abstract_inverted_index);
      const isReview = /review|meta-analysis|reassessment|critique|limitation/i.test(
        `${title} ${abstract}`,
      );
      items.push({
        title,
        authors: (w.authorships ?? [])
          .slice(0, 3)
          .map((a) => a.author?.display_name ?? "")
          .filter(Boolean),
        year: w.publication_year ?? null,
        doi,
        url: w.primary_location?.landing_page_url ?? (doi ? `https://doi.org/${doi}` : null),
        venue: w.primary_location?.source?.display_name ?? null,
        citedByCount: w.cited_by_count ?? null,
        abstractSnippet: abstract.slice(0, 260) + (abstract.length > 260 ? "…" : ""),
        relation: isReview ? "newer_review" : "related_followup",
      });
      if (items.length >= 2) break;
    }
    return items;
  } catch {
    return [];
  }
}
