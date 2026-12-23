import { describe, expect, it } from "vitest";
import {
  compareNumericClaims,
  computeBibliographicMatch,
  computeIntegrityScore,
  detectCausalOverreach,
  enforceAbstentionGuardrail,
  extractCitationsFromText,
  reconstructOpenAlexAbstract,
} from "@/lib/deterministic";
import type { EvidenceSource } from "@/lib/types";

describe("deterministic forensic engine", () => {
  it("reconstructs OpenAlex inverted-index abstracts in exact token order", () => {
    const inverted = {
      Large: [0],
      language: [1],
      models: [2],
      store: [3],
      knowledge: [4],
      ".": [5],
    };
    expect(reconstructOpenAlexAbstract(inverted)).toBe(
      "Large language models store knowledge.",
    );
  });

  it("extracts DOIs, arXiv IDs, and parenthetical author-year citations", () => {
    const text =
      "RAG improves QA (Lewis et al., 2020; doi:10.48550/arxiv.2005.11401) and relates to arXiv:2301.12345.";
    const hits = extractCitationsFromText(text);
    expect(hits.some((h) => h.doi === "10.48550/arxiv.2005.11401")).toBe(true);
    expect(hits.some((h) => h.arxivId === "2301.12345")).toBe(true);
    expect(hits.some((h) => h.authors.includes("Lewis") && h.year === 2020)).toBe(
      true,
    );
  });

  it("detects numeric mismatches between draft claims and source abstracts", () => {
    const claim = "MultiMedQA used a 120-billion parameter model and reached 95% accuracy.";
    const abstract =
      "We evaluate PaLM (a 540-billion parameter LLM) achieving 67.6% accuracy on MedQA.";
    const checks = compareNumericClaims(claim, abstract);
    expect(checks.find((c) => c.token.includes("120"))?.status).toBe(
      "potential_mismatch",
    );
    expect(checks.find((c) => c.token.includes("95"))?.status).toBe(
      "potential_mismatch",
    );
  });

  it("matches exact percentages within rounding tolerance", () => {
    const checks = compareNumericClaims(
      "Accuracy reached 67.6% on the benchmark.",
      "The model achieved 67.6% accuracy on MedQA.",
    );
    expect(checks[0]?.status).toBe("matched");
  });

  it("flags causal overreach when strong verbs collide with hedged abstracts", () => {
    const flag = detectCausalOverreach(
      "ChatGPT definitively proves it always eliminates learning gaps.",
      "This review explores potential opportunities and threats, noting preliminary and limited evidence.",
    );
    expect(flag.flagged).toBe(true);
    expect(flag.claimSignals).toContain("proves");
    expect(flag.claimSignals).toContain("always");
  });

  it("forces retraction override and blocks VERIFIED verdict", () => {
    const retractedSource: EvidenceSource = {
      sourceApi: "openalex",
      id: "W1",
      title: "RETRACTED: Example study",
      authors: ["Wakefield"],
      year: 1998,
      venue: "Lancet",
      doi: "10.1016/s0140-6736(97)11096-0",
      url: "https://doi.org/10.1016/s0140-6736(97)11096-0",
      abstract:
        "This is a sufficiently long abstract text for testing retraction guardrail behavior in Proofline.",
      isRetracted: true,
      retractionNotice: "OpenAlex flags this work as retracted.",
      citedByCount: 1000,
      match: computeBibliographicMatch(
        { raw: "(Wakefield, 1998)", authors: ["Wakefield"], year: 1998, doi: "10.1016/s0140-6736(97)11096-0" },
        "study",
        {
          title: "RETRACTED: Example study",
          authors: ["Wakefield"],
          year: 1998,
          doi: "10.1016/s0140-6736(97)11096-0",
        },
      ),
    };

    const res = enforceAbstentionGuardrail({
      llmVerdict: "VERIFIED",
      llmConfidence: "high",
      citation: {
        raw: "(Wakefield, 1998)",
        authors: ["Wakefield"],
        year: 1998,
        doi: "10.1016/s0140-6736(97)11096-0",
      },
      evidence: retractedSource,
      doiLookupFailed: false,
      numericChecks: [],
      causalFlag: { flagged: false, claimSignals: [], sourceHedgingSignals: [], note: "" },
    });
    expect(res.verdict).toBe("CONTRADICTED");
    expect(res.retractionAlert).toBeTruthy();
  });

  it("abstains (UNVERIFIABLE) when matched paper has no open abstract", () => {
    const paywalled: EvidenceSource = {
      sourceApi: "crossref",
      id: "C1",
      title: "Paywalled study",
      authors: ["Smith"],
      year: 2022,
      venue: "Journal",
      doi: "10.1000/test.2022",
      url: "https://doi.org/10.1000/test.2022",
      abstract: "",
      isRetracted: false,
      citedByCount: 12,
      match: {
        doiExact: true,
        titleSimilarity: 0.8,
        authorOverlap: 1,
        yearDelta: 0,
        compositeScore: 0.98,
      },
    };

    const res = enforceAbstentionGuardrail({
      llmVerdict: "VERIFIED",
      llmConfidence: "high",
      citation: { raw: "(Smith, 2022)", authors: ["Smith"], year: 2022, doi: "10.1000/test.2022" },
      evidence: paywalled,
      doiLookupFailed: false,
      numericChecks: [],
      causalFlag: { flagged: false, claimSignals: [], sourceHedgingSignals: [], note: "" },
    });
    expect(res.verdict).toBe("UNVERIFIABLE");
    expect(res.abstentionReason).toContain("abstract");
  });

  it("excludes UNVERIFIABLE abstentions from the integrity score denominator", () => {
    const score = computeIntegrityScore([
      "VERIFIED",
      "UNVERIFIABLE",
      "UNVERIFIABLE",
    ]);
    expect(score.integrityScore).toBe(100);
    expect(score.verificationCoverage).toBe(33);
  });

  it("preserves balanced parentheses in Elsevier/Lancet DOIs", () => {
    const hits = extractCitationsFromText(
      "A study claimed links (Wakefield et al., 1998; doi:10.1016/s0140-6736(97)11096-0).",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].doi).toBe("10.1016/s0140-6736(97)11096-0");
    expect(hits[0].authors).toEqual(["Wakefield"]);
    expect(hits[0].year).toBe(1998);
  });

  it("splits sentences without breaking inside parenthetical citations, et al., or DOIs", async () => {
    const { splitSentencesWithOffsets } = await import("@/lib/deterministic");
    const draft =
      "MultiMedQA achieved 67.6% accuracy (Singhal et al., 2023; doi:10.1038/s41586-023-06291-2).\n\nA retracted paper claimed links (Wakefield et al., 1998; doi:10.1016/s0140-6736(97)11096-0).";
    const spans = splitSentencesWithOffsets(draft);
    expect(spans).toHaveLength(2);
    expect(spans[0].text).toContain("doi:10.1038/s41586-023-06291-2");
    expect(spans[1].text).toContain("doi:10.1016/s0140-6736(97)11096-0");
  });
});
