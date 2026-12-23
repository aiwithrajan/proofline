export type Verdict =
  | "VERIFIED"
  | "OVERCLAIMED"
  | "CONTRADICTED"
  | "PHANTOM"
  | "UNVERIFIABLE";

export type CausalStrength =
  | "descriptive"
  | "correlational"
  | "causal"
  | "prescriptive";

export type UserMode = "researcher" | "educator";

export type LLMProviderKind = "gemini" | "openai-compatible" | "ollama";

export interface LLMRuntimeConfig {
  provider?: LLMProviderKind;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface ActiveProviderInfo {
  available: boolean;
  provider: LLMProviderKind | "none";
  model: string;
  source: "byo" | "env" | "ollama-auto" | "none";
  endpointLabel: string;
  note?: string;
}

export interface ExtractedCitation {
  raw: string;
  doi?: string;
  arxivId?: string;
  url?: string;
  authors: string[];
  year?: number;
  titleGuess?: string;
}

export interface ExtractedClaim {
  id: string;
  rawText: string;
  normalizedClaim: string;
  startIndex: number;
  endIndex: number;
  causalStrength: CausalStrength;
  citation?: ExtractedCitation;
  searchQuery: string;
  isCheckable: boolean;
}

export interface MatchBreakdown {
  doiExact: boolean;
  titleSimilarity: number;
  authorOverlap: number;
  yearDelta: number | null;
  compositeScore: number;
}

export interface EvidenceSource {
  sourceApi: "openalex" | "crossref" | "arxiv";
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  doi: string | null;
  url: string | null;
  abstract: string;
  isRetracted: boolean;
  retractionNotice?: string;
  citedByCount: number | null;
  match: MatchBreakdown;
}

export interface NumericCheck {
  token: string;
  kind: "percent" | "sample" | "pvalue" | "multiplier" | "unit" | "number";
  status: "matched" | "ungrounded" | "potential_mismatch";
  sourceMatch?: string;
  note: string;
}

export interface CausalFlag {
  flagged: boolean;
  claimSignals: string[];
  sourceHedgingSignals: string[];
  note: string;
}

export interface CounterEvidenceItem {
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  url: string | null;
  venue: string | null;
  citedByCount: number | null;
  abstractSnippet: string;
  relation: "newer_review" | "related_followup";
}

export interface ClaimAudit {
  id: string;
  rawText: string;
  normalizedClaim: string;
  startIndex: number;
  endIndex: number;
  causalStrength: CausalStrength;
  citation?: ExtractedCitation;
  verdict: Verdict;
  confidence: "high" | "medium" | "low";
  rationale: string;
  verbatimQuote: string | null;
  evidenceSource: EvidenceSource | null;
  candidatesChecked: number;
  apisQueried: Array<"openalex" | "crossref" | "arxiv">;
  numericChecks: NumericCheck[];
  causalFlag: CausalFlag;
  metadataWarnings: string[];
  retractionAlert: string | null;
  suggestedRewrite: string | null;
  abstentionReason: string | null;
  guardrailApplied: string | null;
  counterEvidence: CounterEvidenceItem[];
  editState: "pending" | "accepted" | "rejected";
}

export interface AuditSummary {
  totalClaims: number;
  counts: Record<Verdict, number>;
  retractedCount: number;
  integrityScore: number | null;
  verificationCoverage: number;
  providerUsed: ActiveProviderInfo;
  apisUsed: string[];
  durationMs: number;
  completedAt: string;
  limitations: string[];
}

export interface AuditResult {
  draftText: string;
  draftTitle?: string;
  claims: ClaimAudit[];
  summary: AuditSummary;
}

export type PipelineStage =
  | "extracting"
  | "retrieving"
  | "verifying"
  | "counter_evidence"
  | "done";

export type StreamEvent =
  | { type: "provider"; provider: ActiveProviderInfo }
  | { type: "status"; stage: PipelineStage; message: string }
  | { type: "claims_extracted"; claims: ExtractedClaim[] }
  | {
      type: "claim_progress";
      claimId: string;
      stage: "retrieving" | "verifying" | "counter_evidence";
      message: string;
    }
  | { type: "claim_verified"; claim: ClaimAudit; completed: number; total: number }
  | { type: "complete"; summary: AuditSummary }
  | { type: "error"; message: string; code?: string };

export interface SampleDraft {
  id: string;
  title: string;
  category: string;
  description: string;
  expectedHighlights: string[];
  text: string;
}
