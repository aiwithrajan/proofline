import { z } from "zod";
import {
  buildMetadataWarnings,
  compareNumericClaims,
  computeIntegrityScore,
  detectCausalOverreach,
  enforceAbstentionGuardrail,
  extractCitationsFromText,
  normalizeDoi,
  splitSentencesWithOffsets,
} from "./deterministic";
import {
  generateStructuredJson,
  resolveActiveProvider,
  stripProviderSecrets,
} from "./llm";
import { findCounterEvidence, retrieveEvidence } from "./scholarly";
import type {
  ClaimAudit,
  ExtractedCitation,
  ExtractedClaim,
  LLMRuntimeConfig,
  StreamEvent,
  Verdict,
} from "./types";

const MAX_CLAIMS = 12;

const ExtractionSchema = z.object({
  claims: z
    .array(
      z.object({
        rawText: z.string().min(8),
        normalizedClaim: z.string().min(8),
        causalStrength: z
          .enum(["descriptive", "correlational", "causal", "prescriptive"])
          .default("descriptive"),
        citation: z
          .object({
            raw: z.string().optional(),
            doi: z.string().nullable().optional(),
            arxivId: z.string().nullable().optional(),
            authors: z.array(z.string()).optional(),
            year: z.number().int().min(1800).max(2035).nullable().optional(),
            titleGuess: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
        searchQuery: z.string().min(3),
        isCheckable: z.boolean().default(true),
      }),
    )
    .max(MAX_CLAIMS),
});

const EntailmentSchema = z.object({
  verdict: z.enum([
    "VERIFIED",
    "OVERCLAIMED",
    "CONTRADICTED",
    "PHANTOM",
    "UNVERIFIABLE",
  ]),
  confidence: z.enum(["high", "medium", "low"]).default("medium"),
  rationale: z.string().min(10),
  verbatimQuote: z.string().nullable().optional(),
  suggestedRewrite: z.string().nullable().optional(),
});

function locateSpan(
  draftText: string,
  snippet: string,
  searchFrom = 0,
): { startIndex: number; endIndex: number } {
  const exact = draftText.indexOf(snippet, searchFrom);
  if (exact !== -1) {
    return { startIndex: exact, endIndex: exact + snippet.length };
  }
  const exactAnywhere = draftText.indexOf(snippet);
  if (exactAnywhere !== -1) {
    return { startIndex: exactAnywhere, endIndex: exactAnywhere + snippet.length };
  }
  // Fuzzy anchor: first 28 chars
  const head = snippet.trim().slice(0, 28);
  const headIdx = head.length > 6 ? draftText.indexOf(head) : -1;
  if (headIdx !== -1) {
    const sentenceEnd = draftText.indexOf(".", headIdx + head.length);
    const endIdx =
      sentenceEnd !== -1 && sentenceEnd - headIdx < snippet.length + 120
        ? sentenceEnd + 1
        : Math.min(draftText.length, headIdx + snippet.length);
    return { startIndex: headIdx, endIndex: endIdx };
  }
  return { startIndex: -1, endIndex: -1 };
}

function mergeCitation(
  llmCitation: z.infer<typeof ExtractionSchema>["claims"][number]["citation"],
  rawText: string,
): ExtractedCitation | undefined {
  const detHits = extractCitationsFromText(rawText);
  const det = detHits[0];
  const detDoi = detHits.find((h) => h.doi)?.doi;
  const detArxiv = detHits.find((h) => h.arxivId)?.arxivId;
  const detAuthorHit = detHits.find((h) => h.authors.length > 0);

  if (!llmCitation && !det) return undefined;

  const doi = normalizeDoi(llmCitation?.doi ?? detDoi ?? undefined);
  const arxivId = llmCitation?.arxivId?.trim() || detArxiv;
  const authors =
    llmCitation?.authors && llmCitation.authors.length > 0
      ? llmCitation.authors
      : detAuthorHit?.authors ?? [];
  const year =
    typeof llmCitation?.year === "number"
      ? llmCitation.year
      : detAuthorHit?.year ?? undefined;
  const raw = llmCitation?.raw?.trim() || det?.raw || doi || arxivId || "";

  if (!doi && !arxivId && authors.length === 0 && !year && !llmCitation?.titleGuess) {
    return undefined;
  }

  return {
    raw,
    doi,
    arxivId: arxivId || undefined,
    authors,
    year,
    titleGuess: llmCitation?.titleGuess?.trim() || undefined,
  };
}

function buildFallbackExtraction(draftText: string): ExtractedClaim[] {
  const sentences = splitSentencesWithOffsets(draftText);
  return sentences
    .filter((s) => s.text.length >= 25)
    .slice(0, MAX_CLAIMS)
    .map((s, idx) => {
      const citations = extractCitationsFromText(s.text);
      const queryWords = s.text
        .replace(/\([^)]*\)/g, " ")
        .replace(/[^\w\s-]/g, " ")
        .trim()
        .split(/\s+/)
        .slice(0, 10)
        .join(" ");
      return {
        id: `claim-${idx + 1}`,
        rawText: s.text,
        normalizedClaim: s.text.replace(/\((?:[^()]|\([^()]*\))*\)/g, "").replace(/\s+([.,;:])/g, "$1").trim(),
        startIndex: s.startIndex,
        endIndex: s.endIndex,
        causalStrength: /\b(prov(?:e|es|ed)|caus(?:e|es|ed)|eliminat(?:e|es)|guarante(?:e|es))\b/i.test(
          s.text,
        )
          ? "causal"
          : "descriptive",
        citation: citations[0],
        searchQuery: queryWords || s.text.slice(0, 60),
        isCheckable: true,
      };
    });
}

const EXTRACTION_SYSTEM_PROMPT = `You are a forensic scientific claim extractor.
Split the user's draft into atomic checkable factual, statistical, or cited claims (maximum ${MAX_CLAIMS}).
Rules:
1. Copy rawText VERBATIM from the draft (exact substring, keeping inline citations like (Author, Year; doi:...)).
2. Extract DOI, arXiv ID, author surnames, and year if cited. Keep doi as bare "10.xxxx/..." without URL prefix.
3. Produce a concise searchQuery (5-10 domain keywords, no filler) suitable for querying OpenAlex/CrossRef.
4. Set causalStrength to "causal" if it asserts cause/effect, proof, guarantees, or elimination; "correlational" for associations; "prescriptive" for recommendations; else "descriptive".
5. Ignore pure headings, greetings, or transition sentences.
Return JSON strictly matching: { "claims": [ { "rawText": string, "normalizedClaim": string, "causalStrength": "descriptive"|"correlational"|"causal"|"prescriptive", "citation": { "raw": string, "doi": string|null, "arxivId": string|null, "authors": string[], "year": number|null, "titleGuess": string|null } | null, "searchQuery": string, "isCheckable": boolean } ] }`;

const ENTAILMENT_SYSTEM_PROMPT = `You are Proofline, a strict, conservative scientific claim verifier.
You MUST evaluate the claim using ONLY the retrieved scholarly abstract provided below. NEVER rely on prior memory or assume details absent from the abstract.

Verdict definitions:
- VERIFIED: The retrieved abstract directly supports the claim and matches its strength and key quantities.
- OVERCLAIMED: The source relates to the claim, but the draft exaggerates scope, certainty, causality (e.g., claims "proves", "always", "eliminates", "guarantees"), ignores threats/limitations stated in the abstract, OR states a mismatched quantity.
- CONTRADICTED: The retrieved abstract clearly refutes or finds the opposite of the claim.
- UNVERIFIABLE: The abstract lacks enough information to confirm or refute the specific claim. Prefer UNVERIFIABLE over guessing.
- PHANTOM: Only if explicitly indicated no matching work exists.

Output rules:
1. verbatimQuote: Copy a SHORT exact quote (1 sentence max) from the retrieved abstract that grounds your verdict. Set null if none fits.
2. rationale: 1-3 crisp, evidence-based sentences explaining exactly why the abstract supports, weakens, contradicts, or cannot verify the claim.
3. suggestedRewrite: If verdict is OVERCLAIMED or CONTRADICTED, provide a faithful, properly hedged rewrite of the sentence preserving the inline citation. Otherwise null.
Return strict JSON: { "verdict": "VERIFIED"|"OVERCLAIMED"|"CONTRADICTED"|"PHANTOM"|"UNVERIFIABLE", "confidence": "high"|"medium"|"low", "rationale": string, "verbatimQuote": string|null, "suggestedRewrite": string|null }`;

export async function runAuditPipeline(params: {
  draftText: string;
  draftTitle?: string;
  llmConfig?: LLMRuntimeConfig;
  emit: (event: StreamEvent) => void;
}): Promise<void> {
  const startTime = Date.now();
  const { draftText, llmConfig, emit } = params;

  const provider = await resolveActiveProvider(llmConfig);
  const publicProvider = stripProviderSecrets(provider);
  emit({ type: "provider", provider: publicProvider });

  if (!provider.available) {
    emit({
      type: "error",
      code: "NO_LLM_PROVIDER",
      message:
        provider.note ??
        "No LLM provider configured. Open Settings to connect Gemini, an OpenAI-compatible key (e.g. Adaption/OpenAI/Groq), or local Ollama.",
    });
    return;
  }

  // Stage 1: Atomic Claim Extraction
  emit({
    type: "status",
    stage: "extracting",
    message: `Decomposing draft into checkable claims with ${publicProvider.model}…`,
  });

  // For local Ollama, run deterministic citation-aware claim segmentation first when the draft
  // already consists of clean cited sentences so we save a slow cold extraction roundtrip and
  // preserve exact verbatim DOIs and character offsets.
  const preSplit = buildFallbackExtraction(draftText);
  const allHaveExplicitCitations =
    preSplit.length >= 1 &&
    preSplit.length <= MAX_CLAIMS &&
    preSplit.every((c) => Boolean(c.citation?.doi || c.citation?.arxivId));

  let claims: ExtractedClaim[] = [];
  if (provider.provider === "ollama" && allHaveExplicitCitations) {
    claims = preSplit;
  } else {
    try {
      const extracted = await generateStructuredJson({
        provider,
        systemPrompt: EXTRACTION_SYSTEM_PROMPT,
        userPrompt: `DRAFT:\n"""\n${draftText}\n"""`,
        schema: ExtractionSchema,
      });

      let cursor = 0;
      claims = extracted.claims
        .filter((c) => c.isCheckable)
        .slice(0, MAX_CLAIMS)
        .map((c, idx) => {
          const span = locateSpan(draftText, c.rawText, cursor);
          if (span.endIndex > cursor) cursor = span.endIndex;
          return {
            id: `claim-${idx + 1}`,
            rawText: c.rawText.trim(),
            normalizedClaim: c.normalizedClaim.trim(),
            startIndex: span.startIndex,
            endIndex: span.endIndex,
            causalStrength: c.causalStrength ?? "descriptive",
            citation: mergeCitation(c.citation, c.rawText),
            searchQuery: c.searchQuery.trim(),
            isCheckable: true,
          };
        });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Extraction error";
      if (/401|403|invalid api key|unauthorized|quota/i.test(msg)) {
        emit({ type: "error", code: "LLM_AUTH_ERROR", message: msg });
        return;
      }
      claims = preSplit;
    }
  }

  if (claims.length === 0) {
    claims = buildFallbackExtraction(draftText);
  }

  if (claims.length === 0) {
    emit({
      type: "error",
      code: "NO_CLAIMS",
      message:
        "No checkable factual claims were found in the submitted text. Try pasting a paragraph with at least one factual assertion or citation.",
    });
    return;
  }

  emit({ type: "claims_extracted", claims });

  // Stages 2-4 per claim (limited concurrency = 2 to stay polite to scholarly APIs & local Ollama)
  const apisUsedSet = new Set<string>();
  const auditedClaims: ClaimAudit[] = [];
  let completed = 0;

  emit({
    type: "status",
    stage: "retrieving",
    message: `Querying OpenAlex, CrossRef, and arXiv for ${claims.length} claims…`,
  });

  const processClaim = async (claim: ExtractedClaim): Promise<ClaimAudit> => {
    emit({
      type: "claim_progress",
      claimId: claim.id,
      stage: "retrieving",
      message: claim.citation?.doi
        ? `Resolving DOI ${claim.citation.doi} on CrossRef & OpenAlex…`
        : `Searching open scholarly indexes…`,
    });

    const retrieval = await retrieveEvidence(claim.citation, claim.searchQuery);
    retrieval.apisQueried.forEach((a) => apisUsedSet.add(a));
    const source = retrieval.bestSource;

    const metadataWarnings = buildMetadataWarnings(claim.citation, source);
    const numericChecks = compareNumericClaims(
      claim.rawText,
      source?.abstract ?? "",
    );
    const causalFlag = detectCausalOverreach(
      claim.rawText,
      source?.abstract ?? "",
    );

    let llmVerdict: Verdict = "UNVERIFIABLE";
    let llmConfidence: "high" | "medium" | "low" = "low";
    let rationale = "";
    let verbatimQuote: string | null = null;
    let suggestedRewrite: string | null = null;

    // Only call LLM entailment when we actually have an abstract to ground it!
    if (
      source &&
      !source.isRetracted &&
      !retrieval.doiLookupFailed &&
      source.abstract.trim().length >= 60
    ) {
      emit({
        type: "claim_progress",
        claimId: claim.id,
        stage: "verifying",
        message: `Running grounded entailment check against "${source.title.slice(0, 48)}…"`,
      });

      const verifierPrompt = `CLAIM FROM DRAFT:
"${claim.rawText}"

DETERMINISTIC CHECKS ALREADY RUN:
- Numeric checks: ${numericChecks.length > 0 ? numericChecks.map((n) => `${n.token} [${n.status}]: ${n.note}`).join(" | ") : "none"}
- Causal-language check: ${causalFlag.flagged ? causalFlag.note : "no overreach flag"}
- Metadata warnings: ${metadataWarnings.length > 0 ? metadataWarnings.join(" | ") : "none"}

RETRIEVED SCHOLARLY RECORD (${source.sourceApi.toUpperCase()}):
- Title: ${source.title}
- Authors: ${source.authors.slice(0, 6).join(", ") || "unknown"}
- Year: ${source.year ?? "unknown"}
- DOI: ${source.doi ?? "none"}
- Abstract (verbatim):
"""
${source.abstract.slice(0, provider.provider === "ollama" ? 1400 : 2600)}
"""`;

      try {
        const result = await generateStructuredJson({
          provider,
          systemPrompt: ENTAILMENT_SYSTEM_PROMPT,
          userPrompt: verifierPrompt,
          schema: EntailmentSchema,
        });
        llmVerdict = result.verdict;
        llmConfidence = result.confidence ?? "medium";
        rationale = result.rationale;
        verbatimQuote = result.verbatimQuote?.trim() || null;
        suggestedRewrite = result.suggestedRewrite?.trim() || null;
      } catch (err) {
        llmVerdict = "UNVERIFIABLE";
        llmConfidence = "low";
        rationale = `Automated entailment step encountered an error (${err instanceof Error ? err.message.slice(0, 120) : "unknown"}). Abstaining for human review.`;
      }
    } else if (source?.isRetracted) {
      rationale =
        source.retractionNotice ||
        "OpenAlex/CrossRef marks this cited work as formally RETRACTED. It must not be cited as valid supporting evidence.";
      suggestedRewrite = `Consider removing this citation or explicitly noting that ${source.authors[0] ?? "the cited work"} (${source.year ?? "n.d."}) has been formally retracted.`;
    } else if (retrieval.doiLookupFailed && claim.citation?.doi) {
      rationale = `The cited DOI (${claim.citation.doi}) did not resolve in CrossRef or OpenAlex. This is a strong indicator of a fabricated, mistyped, or unregistered citation.`;
    } else if (!source) {
      rationale =
        "No matching scholarly record could be retrieved from CrossRef, OpenAlex, or arXiv.";
    } else {
      rationale =
        "The matched record exists, but its abstract is missing or paywalled in open indexes. Proofline abstains rather than guessing from the title alone.";
    }

    const guarded = enforceAbstentionGuardrail({
      llmVerdict,
      llmConfidence,
      citation: claim.citation,
      evidence: source,
      doiLookupFailed: retrieval.doiLookupFailed,
      numericChecks,
      causalFlag,
    });

    if (
      guarded.verdict === "OVERCLAIMED" &&
      !suggestedRewrite &&
      (causalFlag.flagged || numericChecks.some((n) => n.status === "potential_mismatch"))
    ) {
      suggestedRewrite = `Revise to align strictly with the source abstract (remove strong causal terms such as ${causalFlag.claimSignals.join(", ") || "overbroad phrasing"} and double-check cited figures).`;
    }

    // Verify any quoted snippet actually exists inside the retrieved abstract (anti-hallucination check!)
    if (verbatimQuote && source?.abstract) {
      const normQuote = verbatimQuote.replace(/\s+/g, " ").toLowerCase().trim();
      const normAbs = source.abstract.replace(/\s+/g, " ").toLowerCase();
      if (normQuote.length > 20 && !normAbs.includes(normQuote.slice(0, 28))) {
        verbatimQuote = null;
      }
    }

    // Stage 4: Counter-evidence / newer reviews for matched claims
    let counterEvidence: ClaimAudit["counterEvidence"] = [];
    if (source && !retrieval.doiLookupFailed && guarded.verdict !== "PHANTOM") {
      emit({
        type: "claim_progress",
        claimId: claim.id,
        stage: "counter_evidence",
        message: "Checking OpenAlex for newer systematic reviews & follow-up studies…",
      });
      counterEvidence = await findCounterEvidence(
        claim.searchQuery,
        source.doi,
        source.year ? Math.max(source.year, 2015) : null,
      );
    }

    completed += 1;
    const audit: ClaimAudit = {
      id: claim.id,
      rawText: claim.rawText,
      normalizedClaim: claim.normalizedClaim,
      startIndex: claim.startIndex,
      endIndex: claim.endIndex,
      causalStrength: claim.causalStrength,
      citation: claim.citation,
      verdict: guarded.verdict,
      confidence: guarded.confidence,
      rationale,
      verbatimQuote,
      evidenceSource: source,
      candidatesChecked: retrieval.candidatesChecked,
      apisQueried: retrieval.apisQueried,
      numericChecks,
      causalFlag,
      metadataWarnings,
      retractionAlert: guarded.retractionAlert,
      suggestedRewrite,
      abstentionReason: guarded.abstentionReason,
      guardrailApplied: guarded.guardrailApplied,
      counterEvidence,
      editState: "pending",
    };

    emit({
      type: "claim_verified",
      claim: audit,
      completed,
      total: claims.length,
    });
    return audit;
  };

  // Local Ollama serves one generation comfortably at a time; cloud APIs handle concurrency=2
  const CONCURRENCY = provider.provider === "ollama" ? 1 : 2;
  let index = 0;
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, claims.length) },
    async () => {
      while (index < claims.length) {
        const myIdx = index++;
        const result = await processClaim(claims[myIdx]);
        auditedClaims[myIdx] = result;
      }
    },
  );
  await Promise.all(workers);

  const counts: Record<Verdict, number> = {
    VERIFIED: 0,
    OVERCLAIMED: 0,
    CONTRADICTED: 0,
    PHANTOM: 0,
    UNVERIFIABLE: 0,
  };
  let retractedCount = 0;
  for (const c of auditedClaims) {
    counts[c.verdict] += 1;
    if (c.retractionAlert) retractedCount += 1;
  }

  const { integrityScore, verificationCoverage } = computeIntegrityScore(
    auditedClaims.map((c) => c.verdict),
  );

  emit({
    type: "complete",
    summary: {
      totalClaims: auditedClaims.length,
      counts,
      retractedCount,
      integrityScore,
      verificationCoverage,
      providerUsed: publicProvider,
      apisUsed: Array.from(apisUsedSet),
      durationMs: Date.now() - startTime,
      completedAt: new Date().toISOString(),
      limitations: [
        "Verification relies on open-access metadata and abstracts from OpenAlex, CrossRef, and arXiv — full paywalled PDFs are not read.",
        "Abstracts omit secondary tables and subgroup findings; an UNVERIFIABLE or ungrounded number flag requires manual full-text check.",
        "Automated flags are assistive triage signals and must never be used alone as proof of academic misconduct.",
      ],
    },
  });
}
