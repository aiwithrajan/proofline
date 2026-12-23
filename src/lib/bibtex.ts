import { normalizeDoi } from "./deterministic";
import type { EvidenceSource, ExtractedCitation } from "./types";

export interface BibEntry {
  key: string;
  entryType: string;
  title?: string;
  authors: string[];
  year?: number;
  doi?: string;
  journal?: string;
  raw: string;
}

export type BibStatus =
  | "VERIFIED"
  | "METADATA_MISMATCH"
  | "RETRACTED"
  | "PHANTOM"
  | "AMBIGUOUS";

export interface BibAuditItem {
  entry: BibEntry;
  status: BibStatus;
  issues: string[];
  evidence: EvidenceSource | null;
  correctedBibtex: string | null;
  apisQueried: Array<"openalex" | "crossref" | "arxiv">;
}

function readBalancedValue(src: string, start: number): { value: string; end: number } {
  while (start < src.length && /\s/.test(src[start])) start++;
  if (src[start] === "{") {
    let depth = 0;
    let i = start;
    while (i < src.length) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") {
        depth--;
        if (depth === 0) {
          return { value: src.slice(start + 1, i), end: i + 1 };
        }
      }
      i++;
    }
    return { value: src.slice(start + 1), end: src.length };
  }
  if (src[start] === '"') {
    let i = start + 1;
    while (i < src.length && !(src[i] === '"' && src[i - 1] !== "\\")) i++;
    return { value: src.slice(start + 1, i), end: i + 1 };
  }
  let i = start;
  while (i < src.length && src[i] !== "," && src[i] !== "}") i++;
  return { value: src.slice(start, i).trim(), end: i };
}

function cleanBibValue(raw: string): string {
  return raw.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Pure TypeScript BibTeX parser (handles nested braces, quotes, multi-line fields,
 * and standard @article / @inproceedings / @misc / @book entries).
 */
export function parseBibtex(input: string): BibEntry[] {
  const entries: BibEntry[] = [];
  let idx = 0;

  while (idx < input.length) {
    const at = input.indexOf("@", idx);
    if (at === -1) break;
    const headerMatch = input.slice(at).match(/^@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/);
    if (!headerMatch) {
      idx = at + 1;
      continue;
    }

    const entryType = headerMatch[1].toLowerCase();
    const key = headerMatch[2].trim();
    if (entryType === "comment" || entryType === "string" || entryType === "preamble") {
      idx = at + headerMatch[0].length;
      continue;
    }

    // Find matching closing brace for the entry
    let depth = 0;
    let bodyStart = at + headerMatch[0].indexOf("{");
    let end = bodyStart;
    while (end < input.length) {
      if (input[end] === "{") depth++;
      else if (input[end] === "}") {
        depth--;
        if (depth === 0) break;
      }
      end++;
    }

    const raw = input.slice(at, end + 1);
    const body = input.slice(at + headerMatch[0].length, end);
    const fields: Record<string, string> = {};

    let p = 0;
    while (p < body.length) {
      while (p < body.length && /[\s,]/.test(body[p])) p++;
      const nameMatch = body.slice(p).match(/^([a-zA-Z][a-zA-Z0-9_-]*)\s*=/);
      if (!nameMatch) break;
      const fieldName = nameMatch[1].toLowerCase();
      p += nameMatch[0].length;
      const parsed = readBalancedValue(body, p);
      fields[fieldName] = cleanBibValue(parsed.value);
      p = parsed.end;
    }

    const authors = fields.author
      ? fields.author
          .split(/\s+and\s+/i)
          .map((a) => a.trim())
          .filter(Boolean)
      : [];
    const yearNum = fields.year ? parseInt(fields.year, 10) : NaN;

    entries.push({
      key,
      entryType,
      title: fields.title,
      authors,
      year: Number.isFinite(yearNum) ? yearNum : undefined,
      doi: normalizeDoi(fields.doi),
      journal: fields.journal || fields.booktitle || fields.publisher,
      raw,
    });

    idx = end + 1;
  }

  return entries;
}

export function bibEntryToCitation(entry: BibEntry): ExtractedCitation {
  return {
    raw: `@${entry.entryType}{${entry.key}}`,
    doi: entry.doi,
    authors: entry.authors,
    year: entry.year,
    titleGuess: entry.title,
  };
}

export function buildCorrectedBibtex(entry: BibEntry, source: EvidenceSource): string {
  const authors = source.authors.length > 0 ? source.authors.join(" and ") : entry.authors.join(" and ");
  const lines = [`@${entry.entryType}{${entry.key},`];
  lines.push(`  title = {${source.title}},`);
  if (authors) lines.push(`  author = {${authors}},`);
  if (source.year) lines.push(`  year = {${source.year}},`);
  if (source.venue || entry.journal) {
    const field = entry.entryType === "inproceedings" ? "booktitle" : "journal";
    lines.push(`  ${field} = {${source.venue || entry.journal}},`);
  }
  if (source.doi) lines.push(`  doi = {${source.doi}},`);
  lines.push(`}`);
  return lines.join("\n");
}

export const SAMPLE_BIBTEX = `@article{lewis2020rag,
  title = {Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks},
  author = {Patrick Lewis and Ethan Perez and Aleksandra Piktus},
  year = {2020},
  doi = {10.48550/arxiv.2005.11401}
}

@article{singhal2023wrongyear,
  title = {Large language models encode clinical knowledge},
  author = {Karan Singhal and Shekoofeh Azizi},
  year = {2021},
  journal = {Nature},
  doi = {10.1038/s41586-023-06291-2}
}

@article{wakefield1998retracted,
  title = {Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children},
  author = {Andrew Wakefield},
  year = {1998},
  journal = {The Lancet},
  doi = {10.1016/s0140-6736(97)11096-0}
}

@article{hargrove2025phantom,
  title = {Randomized Trial of Automated Grading Across Four Thousand Undergraduates},
  author = {K. Hargrove and M. Lindholm},
  year = {2025},
  journal = {Nature Education},
  doi = {10.1038/s41586-025-99999-z}
}`;
