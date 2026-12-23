import type {
  CausalFlag,
  EvidenceSource,
  ExtractedCitation,
  MatchBreakdown,
  NumericCheck,
  Verdict,
} from "./types";

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "for",
  "to",
  "and",
  "or",
  "by",
  "with",
  "from",
  "at",
  "is",
  "are",
  "was",
  "were",
  "be",
  "as",
  "that",
  "this",
  "into",
  "using",
  "based",
  "via",
  "et",
  "al",
]);

const STRONG_CAUSAL_PATTERNS: Array<[string, RegExp]> = [
  ["proves", /\bprov(?:e|es|ed|ing)\b/i],
  ["causes", /\bcaus(?:e|es|ed|ing)\b/i],
  ["eliminates", /\beliminat(?:e|es|ed|ing)\b/i],
  ["guarantees", /\bguarante(?:e|es|ed|ing)\b/i],
  ["definitively", /\bdefinitiv(?:e|ely)\b/i],
  ["completely replaces", /\bcompletely\s+replac(?:e|es|ed|ing)\b/i],
  ["always", /\balways\b/i],
  ["never", /\bnever\b/i],
  ["solves", /\bsolv(?:e|es|ed|ing)\b/i],
  ["directly leads to", /\bdirectly\s+lead(?:s|ing)?\s+to\b/i],
  ["cures", /\bcur(?:e|es|ed|ing)\b/i],
  ["outperforms all", /\boutperforms\s+all\b/i],
];

const HEDGING_PATTERNS: Array<[string, RegExp]> = [
  ["may", /\bmay\b/i],
  ["might", /\bmight\b/i],
  ["suggests", /\bsuggest(?:s|ed|ing)?\b/i],
  ["associated with", /\bassociated\s+with\b/i],
  ["correlated", /\bcorrelat(?:e|ed|es|ion|ional)\b/i],
  ["potential", /\bpotential(?:ly)?\b/i],
  ["could", /\bcould\b/i],
  ["limited", /\blimited\b/i],
  ["preliminary", /\bpreliminary\b/i],
  ["benchmark", /\bbenchmark(?:s|ed)?\b/i],
  ["opportunities and threats", /\bthreats?\b|\bchallenges?\b|\bopportunities\b/i],
  ["explores", /\bexplor(?:e|es|ed|ing)\b/i],
];

/**
 * Reconstructs plaintext abstract from OpenAlex inverted index format.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const positioned = new Map<number, string>();
  for (const [token, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0) {
        positioned.set(pos, token);
      }
    }
  }
  if (positioned.size === 0) return "";
  const keys = Array.from(positioned.keys()).sort((a, b) => a - b);
  return keys
    .map((idx) => positioned.get(idx) ?? "")
    .join(" ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

export function normalizeDoi(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[.,;\]]+$/, "")
    .toLowerCase();
  // Strip trailing closing parentheses only when unmatched (preserves Elsevier DOIs like 10.1016/s0140-6736(97)11096-0)
  while (cleaned.endsWith(")")) {
    const opens = (cleaned.match(/\(/g) ?? []).length;
    const closes = (cleaned.match(/\)/g) ?? []).length;
    if (closes > opens) {
      cleaned = cleaned.slice(0, -1).replace(/[.,;\]]+$/, "");
    } else {
      break;
    }
  }
  if (/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(cleaned)) {
    return cleaned;
  }
  return undefined;
}

export function tokenizeTitle(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenizeTitle(a);
  const setB = tokenizeTitle(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function extractAuthorSurname(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return "";
  if (trimmed.includes(",")) {
    return trimmed.split(",")[0].trim().toLowerCase().replace(/[^a-z-]/g, "");
  }
  const parts = trimmed.split(/\s+/);
  return parts[parts.length - 1].toLowerCase().replace(/[^a-z-]/g, "");
}

/**
 * Deterministic citation extractor run as a safety net alongside LLM extraction.
 */
export function extractCitationsFromText(text: string): ExtractedCitation[] {
  const results: ExtractedCitation[] = [];
  const byKey = new Map<string, ExtractedCitation>();

  const pushUnique = (item: ExtractedCitation) => {
    const key = (item.doi ?? item.arxivId ?? item.raw).toLowerCase().trim();
    if (!key) return;
    const existing = byKey.get(key);
    if (existing) {
      if (existing.authors.length === 0 && item.authors.length > 0) {
        existing.authors = item.authors;
      }
      if (existing.year === undefined && item.year !== undefined) {
        existing.year = item.year;
      }
      if (!existing.arxivId && item.arxivId) {
        existing.arxivId = item.arxivId;
      }
      if (item.raw.length > existing.raw.length) {
        existing.raw = item.raw;
      }
      return;
    }
    byKey.set(key, item);
    results.push(item);
  };

  // Explicit DOIs (allows balanced parentheses inside Elsevier/Lancet DOIs like 10.1016/s0140-6736(97)11096-0)
  const doiRegex = /\b(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s,;\]]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = doiRegex.exec(text)) !== null) {
    const doi = normalizeDoi(m[1]);
    if (doi) {
      pushUnique({ raw: m[0], doi, authors: [] });
    }
  }

  // arXiv IDs
  const arxivRegex = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/gi;
  while ((m = arxivRegex.exec(text)) !== null) {
    pushUnique({ raw: m[0], arxivId: m[1], authors: [] });
  }

  // Parenthetical author-year citations (supports nested parens inside DOIs like Lancet 10.1016/s0140-6736(97)11096-0)
  const parenRegex =
    /\(([A-Z][A-Za-z'-]+(?:\s+et\s+al\.?|\s+(?:&|and)\s+[A-Z][A-Za-z'.-]*)?),?\s*((?:19|20)\d{2})(?:[^()]|\([^()]*\))*\)/g;
  while ((m = parenRegex.exec(text)) !== null) {
    const authorChunk = m[1];
    const year = Number(m[2]);
    const inlineDoiMatch = m[0].match(/10\.\d{4,9}\/[^\s,;\]]+/i);
    const authors = authorChunk
      .replace(/\bet\s+al\.?/gi, "")
      .split(/\s*(?:&|and|,)\s*/i)
      .map((a) => a.trim())
      .filter((a) => a.length > 1);
    pushUnique({
      raw: m[0],
      doi: inlineDoiMatch ? normalizeDoi(inlineDoiMatch[0]) : undefined,
      authors,
      year: Number.isFinite(year) ? year : undefined,
    });
  }

  return results;
}

/**
 * Computes a deterministic bibliographic match score between a citation reference
 * and a retrieved scholarly candidate.
 */
export function computeBibliographicMatch(
  citation: ExtractedCitation | undefined,
  claimQuery: string,
  candidate: {
    title: string;
    authors: string[];
    year: number | null;
    doi: string | null;
  },
): MatchBreakdown {
  const citDoi = normalizeDoi(citation?.doi);
  const candDoi = normalizeDoi(candidate.doi);
  const doiExact = Boolean(citDoi && candDoi && citDoi === candDoi);

  const titleBasis = citation?.titleGuess?.trim() || claimQuery;
  const titleSimilarity = jaccardSimilarity(titleBasis, candidate.title);

  let authorOverlap = 0;
  if (citation && citation.authors.length > 0 && candidate.authors.length > 0) {
    const citSurnames = citation.authors
      .map(extractAuthorSurname)
      .filter(Boolean);
    const candSurnames = new Set(
      candidate.authors.map(extractAuthorSurname).filter(Boolean),
    );
    const hits = citSurnames.filter((s) => candSurnames.has(s)).length;
    authorOverlap = citSurnames.length > 0 ? hits / citSurnames.length : 0;
  }

  let yearDelta: number | null = null;
  if (citation?.year && candidate.year) {
    yearDelta = Math.abs(citation.year - candidate.year);
  }

  if (doiExact) {
    // Still track author/year discrepancies in metadata warnings!
    return {
      doiExact: true,
      titleSimilarity,
      authorOverlap,
      yearDelta,
      compositeScore: 0.98,
    };
  }

  const yearScore =
    yearDelta === null ? 0.5 : yearDelta === 0 ? 1 : yearDelta === 1 ? 0.75 : yearDelta <= 2 ? 0.35 : 0;

  // Weight authors and year strongly when citation has them; otherwise lean on title similarity
  let compositeScore: number;
  if (citation && (citation.authors.length > 0 || citation.year)) {
    const hasAuthors = citation.authors.length > 0;
    const hasYear = citation.year !== undefined;
    if (hasAuthors && hasYear) {
      compositeScore =
        authorOverlap * 0.45 + yearScore * 0.25 + titleSimilarity * 0.3;
    } else if (hasAuthors) {
      compositeScore = authorOverlap * 0.55 + titleSimilarity * 0.45;
    } else {
      compositeScore = yearScore * 0.3 + titleSimilarity * 0.7;
    }
  } else {
    compositeScore = titleSimilarity;
  }

  return {
    doiExact: false,
    titleSimilarity: Number(titleSimilarity.toFixed(3)),
    authorOverlap: Number(authorOverlap.toFixed(3)),
    yearDelta,
    compositeScore: Number(compositeScore.toFixed(3)),
  };
}

interface ParsedNumeric {
  token: string;
  kind: NumericCheck["kind"];
  value: number;
}

export function extractNumericTokens(text: string): ParsedNumeric[] {
  const tokens: ParsedNumeric[] = [];
  const seen = new Set<string>();

  const push = (token: string, kind: NumericCheck["kind"], value: number) => {
    const key = `${kind}:${value}:${token.toLowerCase()}`;
    if (seen.has(key) || !Number.isFinite(value)) return;
    seen.add(key);
    tokens.push({ token: token.trim(), kind, value });
  };

  let m: RegExpExecArray | null;

  // Percentages: e.g. 67.6%, 94 percent
  const pctRe = /\b(\d{1,3}(?:\.\d+)?)\s*(%|percent\b)/gi;
  while ((m = pctRe.exec(text)) !== null) {
    push(m[0], "percent", parseFloat(m[1]));
  }

  // p-values
  const pRe = /\bp\s*([<=>≤≥])\s*(0?\.\d+)\b/gi;
  while ((m = pRe.exec(text)) !== null) {
    push(m[0], "pvalue", parseFloat(m[2]));
  }

  // Sample sizes: n=500, n = 1,200
  const sampleRe = /\bn\s*=\s*(\d{1,3}(?:,\d{3})*|\d+)\b/gi;
  while ((m = sampleRe.exec(text)) !== null) {
    push(m[0], "sample", parseFloat(m[1].replace(/,/g, "")));
  }

  // Multipliers: 3x, 2.5-fold
  const multRe = /\b(\d+(?:\.\d+)?)\s*(?:x\b|-?fold\b)/gi;
  while ((m = multRe.exec(text)) !== null) {
    push(m[0], "multiplier", parseFloat(m[1]));
  }

  // Degree / unit numbers like "1.5 °C" or "540-billion"
  const unitRe = /\b(\d+(?:\.\d+)?)[\s-]*(?:°C|°F|billion|million|thousand|GB|TB|ms|km)\b/gi;
  while ((m = unitRe.exec(text)) !== null) {
    push(m[0], "unit", parseFloat(m[1]));
  }

  return tokens;
}

/**
 * Compares quantitative values in a claim against the retrieved source abstract.
 */
export function compareNumericClaims(
  claimText: string,
  abstractText: string,
): NumericCheck[] {
  // Strip citation years in parentheses so e.g. (2023) is never compared as a metric
  const cleanedClaim = claimText.replace(/\([^)]*\b(?:19|20)\d{2}\b[^)]*\)/g, " ");
  const claimNums = extractNumericTokens(cleanedClaim);
  if (claimNums.length === 0) return [];
  if (!abstractText.trim()) {
    return claimNums.map((cn) => ({
      token: cn.token,
      kind: cn.kind,
      status: "ungrounded",
      note: "Source abstract unavailable to cross-check this quantity.",
    }));
  }

  const sourceNums = extractNumericTokens(abstractText);
  const rawAbstractLower = abstractText.toLowerCase();

  return claimNums.map((cn) => {
    // Direct numeric match within same kind (tolerant to rounding within 0.5 for %)
    const sameKind = sourceNums.filter((sn) => sn.kind === cn.kind);
    const exactOrClose = sameKind.find((sn) =>
      cn.kind === "percent"
        ? Math.abs(sn.value - cn.value) <= 0.5
        : sn.value === cn.value,
    );

    if (exactOrClose) {
      return {
        token: cn.token,
        kind: cn.kind,
        status: "matched",
        sourceMatch: exactOrClose.token,
        note: `Matches "${exactOrClose.token}" reported in the source abstract.`,
      };
    }

    // Check raw string fallback (e.g., "540" appearing in different phrasing)
    if (rawAbstractLower.includes(String(cn.value))) {
      return {
        token: cn.token,
        kind: cn.kind,
        status: "matched",
        sourceMatch: String(cn.value),
        note: `Numeric value ${cn.value} appears in the source abstract.`,
      };
    }

    // If the abstract reports DIFFERENT numbers of the same kind, flag potential mismatch!
    if (sameKind.length > 0) {
      const closest = sameKind.reduce((best, cur) =>
        Math.abs(cur.value - cn.value) < Math.abs(best.value - cn.value)
          ? cur
          : best,
      );
      return {
        token: cn.token,
        kind: cn.kind,
        status: "potential_mismatch",
        sourceMatch: closest.token,
        note: `Claim cites "${cn.token}", but source abstract reports "${closest.token}" (${sameKind
          .map((s) => s.token)
          .slice(0, 3)
          .join(", ")}).`,
      };
    }

    return {
      token: cn.token,
      kind: cn.kind,
      status: "ungrounded",
      note: `Quantity "${cn.token}" was not found in the retrieved abstract (may be inside the full paper or misquoted).`,
    };
  });
}

/**
 * Flags strong causal or absolute language in a claim when the source abstract
 * uses hedged, correlational, or exploratory phrasing.
 */
export function detectCausalOverreach(
  claimText: string,
  abstractText: string,
): CausalFlag {
  const claimSignals: string[] = [];
  for (const [label, re] of STRONG_CAUSAL_PATTERNS) {
    if (re.test(claimText)) claimSignals.push(label);
  }
  const sourceHedgingSignals: string[] = [];
  for (const [label, re] of HEDGING_PATTERNS) {
    if (re.test(abstractText)) sourceHedgingSignals.push(label);
  }

  const flagged = claimSignals.length > 0 && sourceHedgingSignals.length > 0;
  return {
    flagged,
    claimSignals,
    sourceHedgingSignals: sourceHedgingSignals.slice(0, 5),
    note: flagged
      ? `Draft uses strong language (${claimSignals.join(", ")}) while source abstract uses hedged phrasing (${sourceHedgingSignals
          .slice(0, 3)
          .join(", ")}).`
      : claimSignals.length > 0
        ? `Draft contains strong causal/definitive phrasing (${claimSignals.join(", ")}). Verify whether the study design supports it.`
        : "No strong causal overreach markers detected.",
  };
}

export function buildMetadataWarnings(
  citation: ExtractedCitation | undefined,
  source: EvidenceSource | null,
): string[] {
  const warnings: string[] = [];
  if (!source) return warnings;

  if (source.isRetracted) {
    warnings.push(
      source.retractionNotice ||
        "Source record is flagged as RETRACTED in scholarly metadata.",
    );
  }
  if (citation?.year && source.year && Math.abs(citation.year - source.year) > 1) {
    warnings.push(
      `Year mismatch: draft cites ${citation.year}, scholarly record shows ${source.year}.`,
    );
  }
  if (
    citation &&
    citation.authors.length > 0 &&
    source.authors.length > 0 &&
    source.match.authorOverlap === 0
  ) {
    warnings.push(
      `Author mismatch: draft cites ${citation.authors.join(", ")}, but matched record lists ${source.authors
        .slice(0, 3)
        .join(", ")}.`,
    );
  }
  if (citation?.doi && source.doi && !source.match.doiExact) {
    warnings.push(
      `DOI mismatch: draft cites ${citation.doi}, matched record has ${source.doi}.`,
    );
  }
  return warnings;
}

export interface GuardrailOutput {
  verdict: Verdict;
  confidence: "high" | "medium" | "low";
  abstentionReason: string | null;
  guardrailApplied: string | null;
  retractionAlert: string | null;
}

/**
 * Deterministic Responsible-AI guardrail executed after the LLM verifier.
 * Prevents hallucinated confidence when sources are missing, paywalled,
 * retracted, or bibliographically mismatched.
 */
export function enforceAbstentionGuardrail(params: {
  llmVerdict: Verdict;
  llmConfidence: "high" | "medium" | "low";
  citation: ExtractedCitation | undefined;
  evidence: EvidenceSource | null;
  doiLookupFailed: boolean;
  numericChecks: NumericCheck[];
  causalFlag: CausalFlag;
}): GuardrailOutput {
  const {
    llmVerdict,
    llmConfidence,
    citation,
    evidence,
    doiLookupFailed,
    numericChecks,
    causalFlag,
  } = params;

  const hasExplicitCitation = Boolean(
    citation?.doi ||
      citation?.arxivId ||
      (citation?.authors && citation.authors.length > 0 && citation.year),
  );

  // 1. Retracted paper override — never allow a clean VERIFIED verdict
  if (evidence?.isRetracted) {
    return {
      verdict: "CONTRADICTED",
      confidence: "high",
      abstentionReason: null,
      guardrailApplied:
        "Retraction guardrail: source is marked RETRACTED in OpenAlex/CrossRef metadata.",
      retractionAlert:
        evidence.retractionNotice ||
        `This cited work (${evidence.doi ?? evidence.title}) has been formally retracted and should not be cited as valid supporting evidence.`,
    };
  }

  // 2. Explicit DOI failed lookup across both CrossRef and OpenAlex
  if (doiLookupFailed && citation?.doi) {
    return {
      verdict: "PHANTOM",
      confidence: "high",
      abstentionReason: null,
      guardrailApplied:
        "DOI existence guardrail: cited DOI did not resolve in CrossRef or OpenAlex.",
      retractionAlert: null,
    };
  }

  // 3. No matching paper found at all
  if (!evidence) {
    if (hasExplicitCitation && (citation?.titleGuess || citation?.doi)) {
      return {
        verdict: "PHANTOM",
        confidence: "medium",
        abstentionReason:
          "No matching record found in CrossRef, OpenAlex, or arXiv. Confirm spelling or check non-indexed sources before assuming fabrication.",
        guardrailApplied:
          "Citation existence guardrail: zero plausible matches across queried scholarly indexes.",
        retractionAlert: null,
      };
    }
    return {
      verdict: "UNVERIFIABLE",
      confidence: "low",
      abstentionReason:
        "No sufficiently matched scholarly source was retrieved from CrossRef, OpenAlex, or arXiv; abstaining rather than guessing.",
      guardrailApplied:
        "Abstention guardrail: prevented ungrounded LLM verdict without retrieved source text.",
      retractionAlert: null,
    };
  }

  // 4. Author + year cited explicitly, but best candidate barely matches
  if (
    hasExplicitCitation &&
    !evidence.match.doiExact &&
    evidence.match.authorOverlap === 0 &&
    evidence.match.titleSimilarity < 0.35
  ) {
    return {
      verdict: "PHANTOM",
      confidence: "medium",
      abstentionReason:
        "Explicitly cited author/year combination did not match any record in queried open indexes; verify manually in Google Scholar or publisher site.",
      guardrailApplied:
        "Bibliographic mismatch guardrail: top candidate failed both author and title overlap checks.",
      retractionAlert: null,
    };
  }

  // 5. Missing/short abstract — abstain instead of pretending we read the full text
  if (!evidence.abstract || evidence.abstract.trim().length < 60) {
    return {
      verdict: "UNVERIFIABLE",
      confidence: "low",
      abstentionReason:
        "The paper exists, but its abstract is unavailable or paywalled in open indexes. Proofline abstains rather than evaluating the claim from the title alone.",
      guardrailApplied:
        "Missing-abstract abstention guardrail: refused title-only verification.",
      retractionAlert: null,
    };
  }

  // 6. Upgrade overly generous VERIFIED if numeric mismatch or strong causal overreach fired
  const hasMismatch = numericChecks.some((n) => n.status === "potential_mismatch");
  if (llmVerdict === "VERIFIED" && hasMismatch) {
    return {
      verdict: "OVERCLAIMED",
      confidence: "medium",
      abstentionReason: null,
      guardrailApplied:
        "Numeric cross-check guardrail: downgraded VERIFIED because claim contains a figure diverging from the abstract.",
      retractionAlert: null,
    };
  }

  if (llmVerdict === "VERIFIED" && causalFlag.flagged) {
    return {
      verdict: "OVERCLAIMED",
      confidence: "medium",
      abstentionReason: null,
      guardrailApplied:
        "Causal-language guardrail: downgraded VERIFIED due to strong causal phrasing against hedged abstract language.",
      retractionAlert: null,
    };
  }

  return {
    verdict: llmVerdict,
    confidence: llmConfidence,
    abstentionReason:
      llmVerdict === "UNVERIFIABLE"
        ? "Retrieved abstract does not contain enough evidence to confirm or refute the specific claim."
        : null,
    guardrailApplied: null,
    retractionAlert: null,
  };
}

const VERDICT_SCORES: Record<Verdict, number | null> = {
  VERIFIED: 100,
  OVERCLAIMED: 55,
  CONTRADICTED: 10,
  PHANTOM: 0,
  UNVERIFIABLE: null,
};

/**
 * Transparent weighted integrity score (0-100) across evaluable claims.
 * Abstentions (UNVERIFIABLE) are excluded from the denominator and reported
 * separately as Verification Coverage so honest abstention is never penalized.
 */
export function computeIntegrityScore(
  verdicts: Verdict[],
): { integrityScore: number | null; verificationCoverage: number } {
  if (verdicts.length === 0) {
    return { integrityScore: null, verificationCoverage: 0 };
  }
  const scored: number[] = [];
  for (const v of verdicts) {
    const score = VERDICT_SCORES[v];
    if (score !== null) scored.push(score);
  }
  const coverage = Math.round((scored.length / verdicts.length) * 100);
  if (scored.length === 0) {
    return { integrityScore: null, verificationCoverage: coverage };
  }
  const avg = scored.reduce((sum, s) => sum + s, 0) / scored.length;
  return {
    integrityScore: Math.round(avg),
    verificationCoverage: coverage,
  };
}

/**
 * Citation-aware sentence splitter with character offsets.
 * Avoids splitting inside parenthetical citations, DOIs (10.xxxx/...),
 * decimals (67.6%), or common abbreviations (et al., e.g., i.e., Dr., vs.).
 */
export function splitSentencesWithOffsets(
  text: string,
): Array<{ text: string; startIndex: number; endIndex: number }> {
  const results: Array<{ text: string; startIndex: number; endIndex: number }> = [];
  const abbreviations = new Set([
    "al",
    "eg",
    "e.g",
    "ie",
    "i.e",
    "dr",
    "mr",
    "mrs",
    "ms",
    "prof",
    "fig",
    "eq",
    "vs",
    "etc",
    "no",
    "vol",
    "pp",
    "ed",
    "eds",
  ]);

  let parenDepth = 0;
  let segStart = 0;

  const flush = (end: number) => {
    const raw = text.slice(segStart, end);
    const trimmed = raw.trim();
    if (!trimmed) {
      segStart = end;
      return;
    }
    const leadWs = raw.indexOf(trimmed);
    const startIndex = segStart + leadWs;
    results.push({
      text: trimmed,
      startIndex,
      endIndex: startIndex + trimmed.length,
    });
    segStart = end;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[") {
      parenDepth += 1;
      continue;
    }
    if ((ch === ")" || ch === "]") && parenDepth > 0) {
      parenDepth -= 1;
      continue;
    }
    if (ch === "\n") {
      // Blank line or newline outside parens ends a paragraph/claim
      if (parenDepth === 0) {
        flush(i);
      }
      continue;
    }
    if (parenDepth > 0) continue;
    if (ch !== "." && ch !== "!" && ch !== "?") continue;

    const prev = text[i - 1] ?? "";
    const next = text[i + 1] ?? "";

    // Decimal numbers / DOIs / URLs: e.g. 67.6, 10.1038
    if (ch === "." && /\S/.test(next)) continue;

    // Common scholarly abbreviations: et al., Dr., vs.
    const wordBefore = text.slice(Math.max(0, i - 10), i).match(/([A-Za-z.]+)$/)?.[1]?.toLowerCase() ?? "";
    if (ch === "." && abbreviations.has(wordBefore.replace(/^\.+/, ""))) {
      continue;
    }
    // Single-letter initial like "K."
    if (ch === "." && prev && /[A-Z]/.test(prev) && (text[i - 2] === undefined || /\s/.test(text[i - 2]))) {
      continue;
    }

    // Require whitespace or end-of-string after terminator
    if (next === "" || /\s/.test(next)) {
      flush(i + 1);
    }
  }
  flush(text.length);

  return results;
}
