import { describe, expect, it } from "vitest";
import { buildCorrectedBibtex, parseBibtex, SAMPLE_BIBTEX } from "@/lib/bibtex";
import { computeIntegrityScore } from "@/lib/deterministic";
import { computeWordDiff } from "@/lib/diff";
import { checkRateLimit } from "@/lib/rateLimit";
import { getIllustrativeSnapshot } from "@/lib/snapshot";

describe("word-level redline diff engine", () => {
  it("highlights removed exaggerations and added hedges cleanly", () => {
    const tokens = computeWordDiff(
      "ChatGPT always eliminates learning gaps.",
      "ChatGPT may help reduce learning gaps.",
    );
    const removed = tokens.filter((t) => t.type === "removed").map((t) => t.value).join("");
    const added = tokens.filter((t) => t.type === "added").map((t) => t.value).join("");
    expect(removed).toContain("always");
    expect(removed).toContain("eliminates");
    expect(added).toContain("may");
    expect(added).toContain("reduce");
  });

  it("handles identical strings with zero added/removed tokens", () => {
    const tokens = computeWordDiff("Verified claim text.", "Verified claim text.");
    expect(tokens.every((t) => t.type === "equal")).toBe(true);
  });
});

describe("BibTeX parser & auto-corrector", () => {
  it("parses all entries in SAMPLE_BIBTEX including Lancet parenthesized DOI", () => {
    const entries = parseBibtex(SAMPLE_BIBTEX);
    expect(entries).toHaveLength(4);
    expect(entries[0].key).toBe("lewis2020rag");
    expect(entries[0].authors).toEqual(["Patrick Lewis", "Ethan Perez", "Aleksandra Piktus"]);
    expect(entries[2].doi).toBe("10.1016/s0140-6736(97)11096-0");
    expect(entries[3].year).toBe(2025);
  });

  it("emits corrected BibTeX with canonical DOI and year", () => {
    const [entry] = parseBibtex(`@article{singhal2023, title={Old Title}, year={2021}, doi={10.1038/s41586-023-06291-2}}`);
    const fixed = buildCorrectedBibtex(entry, {
      sourceApi: "openalex",
      id: "W1",
      title: "Large language models encode clinical knowledge",
      authors: ["Karan Singhal", "Shekoofeh Azizi"],
      year: 2023,
      venue: "Nature",
      doi: "10.1038/s41586-023-06291-2",
      url: "https://doi.org/10.1038/s41586-023-06291-2",
      abstract: "",
      isRetracted: false,
      citedByCount: 8311,
      match: {
        doiExact: true,
        titleSimilarity: 0.8,
        authorOverlap: 1,
        yearDelta: 2,
        compositeScore: 0.98,
      },
    });
    expect(fixed).toContain("year = {2023}");
    expect(fixed).toContain("journal = {Nature}");
    expect(fixed).toContain("title = {Large language models encode clinical knowledge}");
  });
});

describe("rate limiter & illustrative snapshot consistency", () => {
  it("enforces sliding-window request caps per key", () => {
    const k = `test-ip-${Date.now()}`;
    expect(checkRateLimit(k, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(k, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(k, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("keeps illustrative snapshot math and character offsets internally consistent", () => {
    const snap = getIllustrativeSnapshot();
    const { integrityScore, verificationCoverage } = computeIntegrityScore(
      snap.claims.map((c) => c.verdict),
    );
    expect(snap.summary.integrityScore).toBe(integrityScore);
    expect(snap.summary.verificationCoverage).toBe(verificationCoverage);
    for (const c of snap.claims) {
      expect(c.startIndex).toBeGreaterThanOrEqual(0);
      expect(snap.draftText.slice(c.startIndex, c.endIndex)).toBe(c.rawText);
    }
  });
});
