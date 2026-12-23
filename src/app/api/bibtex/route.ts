import { NextResponse } from "next/server";
import { z } from "zod";
import {
  bibEntryToCitation,
  buildCorrectedBibtex,
  parseBibtex,
  type BibAuditItem,
  type BibStatus,
} from "@/lib/bibtex";
import { buildMetadataWarnings } from "@/lib/deterministic";
import { retrieveEvidence } from "@/lib/scholarly";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const BibRequestSchema = z.object({
  bibtex: z
    .string()
    .trim()
    .min(10, "Paste at least one BibTeX entry.")
    .max(40000, "BibTeX input exceeds 40,000 character MVP limit."),
});

const MAX_ENTRIES = 20;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = BibRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid BibTeX payload." },
      { status: 400 },
    );
  }

  const entries = parseBibtex(parsed.data.bibtex).slice(0, MAX_ENTRIES);
  if (entries.length === 0) {
    return NextResponse.json(
      {
        error:
          "No valid BibTeX entries found. Expected format like @article{key, title = {...}, year = {...}}.",
      },
      { status: 400 },
    );
  }

  const startTime = Date.now();
  const results: BibAuditItem[] = [];

  // Process up to 3 entries concurrently to be polite to CrossRef / OpenAlex
  const CONCURRENCY = 3;
  let index = 0;
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, entries.length) },
    async () => {
      while (index < entries.length) {
        const myIdx = index++;
        const entry = entries[myIdx];
        const citation = bibEntryToCitation(entry);
        const query = entry.title || `${entry.authors[0] ?? ""} ${entry.year ?? ""}`.trim();
        const retrieval = await retrieveEvidence(citation, query);
        const source = retrieval.bestSource;

        let status: BibStatus = "AMBIGUOUS";
        const issues: string[] = [];

        if (retrieval.doiLookupFailed && entry.doi) {
          status = "PHANTOM";
          issues.push(
            `DOI "${entry.doi}" did not resolve in CrossRef or OpenAlex.`,
          );
        } else if (!source) {
          status = entry.doi || entry.title ? "PHANTOM" : "AMBIGUOUS";
          issues.push("No matching scholarly record found across OpenAlex, CrossRef, or arXiv.");
        } else if (source.isRetracted) {
          status = "RETRACTED";
          issues.push(
            source.retractionNotice || "Formally RETRACTED in scholarly metadata.",
          );
        } else {
          const metaWarnings = buildMetadataWarnings(citation, source);
          if (metaWarnings.length > 0) {
            status = "METADATA_MISMATCH";
            issues.push(...metaWarnings);
          } else if (source.match.compositeScore >= 0.55 || source.match.doiExact) {
            status = "VERIFIED";
          } else {
            status = "AMBIGUOUS";
            issues.push(
              `Low bibliographic match (${Math.round(source.match.compositeScore * 100)}%). Confirm manually.`,
            );
          }
          if (!entry.doi && source.doi) {
            issues.push(`Missing DOI in your .bib — verified DOI is ${source.doi}.`);
          }
        }

        results[myIdx] = {
          entry,
          status,
          issues,
          evidence: source,
          correctedBibtex:
            source && status !== "PHANTOM" && status !== "RETRACTED"
              ? buildCorrectedBibtex(entry, source)
              : null,
          apisQueried: retrieval.apisQueried,
        };
      }
    },
  );
  await Promise.all(workers);

  const counts: Record<BibStatus, number> = {
    VERIFIED: 0,
    METADATA_MISMATCH: 0,
    RETRACTED: 0,
    PHANTOM: 0,
    AMBIGUOUS: 0,
  };
  for (const r of results) counts[r.status] += 1;

  return NextResponse.json({
    total: results.length,
    counts,
    durationMs: Date.now() - startTime,
    items: results,
    cleanedBibtex: results
      .map((r) => r.correctedBibtex ?? (r.status === "VERIFIED" ? r.entry.raw : null))
      .filter(Boolean)
      .join("\n\n"),
  });
}
