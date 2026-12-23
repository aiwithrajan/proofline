"use client";

import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileJson,
  FileText,
  FlaskConical,
  GraduationCap,
  Loader2,
  Printer,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeWordDiff } from "@/lib/diff";
import { applyAcceptedRewrites, buildMarkdownReport } from "@/lib/report";
import { SAMPLE_DRAFTS } from "@/lib/samples";
import { getIllustrativeSnapshot } from "@/lib/snapshot";
import type {
  ActiveProviderInfo,
  AuditSummary,
  ClaimAudit,
  ExtractedClaim,
  LLMRuntimeConfig,
  PipelineStage,
  StreamEvent,
  UserMode,
  Verdict,
} from "@/lib/types";
import BibtexPanel from "./BibtexPanel";
import MethodologyModal from "./MethodologyModal";
import SettingsModal from "./SettingsModal";
import VerdictBadge, { VERDICT_META, VerdictIcon } from "./VerdictBadge";

const STAGES: Array<{ id: PipelineStage; label: string }> = [
  { id: "extracting", label: "1. Decompose Claims" },
  { id: "retrieving", label: "2. CrossRef / OpenAlex / arXiv" },
  { id: "verifying", label: "3. Guardrails & Entailment" },
  { id: "counter_evidence", label: "4. Counter-Evidence" },
];

type VerdictFilter = "ALL" | "NEEDS_REVIEW" | Verdict;
type WorkspaceTab = "manuscript" | "bibtex";

export default function ProoflineApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("manuscript");
  const [draftText, setDraftText] = useState(SAMPLE_DRAFTS[0].text);
  const [draftTitle, setDraftTitle] = useState(SAMPLE_DRAFTS[0].title);
  const [mode, setMode] = useState<UserMode>("researcher");
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [isParsingPdf, setIsParsingPdf] = useState(false);

  const [serverProvider, setServerProvider] =
    useState<ActiveProviderInfo | null>(null);
  const [activeProvider, setActiveProvider] =
    useState<ActiveProviderInfo | null>(null);
  const [llmConfig, setLlmConfig] = useState<LLMRuntimeConfig>({});

  const [isRunning, setIsRunning] = useState(false);
  const [isSnapshot, setIsSnapshot] = useState(false);
  const [stage, setStage] = useState<PipelineStage | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [extractedClaims, setExtractedClaims] = useState<ExtractedClaim[]>([]);
  const [claimProgress, setClaimProgress] = useState<Record<string, string>>({});
  const [auditedClaims, setAuditedClaims] = useState<Record<string, ClaimAudit>>(
    {},
  );
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [showDiff, setShowDiff] = useState(true);

  const [showMethodology, setShowMethodology] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copiedRevised, setCopiedRevised] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        if (alive && data?.provider) {
          setServerProvider(data.provider);
          setActiveProvider(data.provider);
        }
      })
      .catch(() => {
        // Ignore transient health check errors
      });
    return () => {
      alive = false;
    };
  }, []);

  const orderedClaims = useMemo(
    () =>
      extractedClaims
        .map((ec) => auditedClaims[ec.id])
        .filter((c): c is ClaimAudit => Boolean(c)),
    [extractedClaims, auditedClaims],
  );

  const filteredClaims = useMemo(() => {
    if (verdictFilter === "ALL") return orderedClaims;
    if (verdictFilter === "NEEDS_REVIEW") {
      return orderedClaims.filter(
        (c) =>
          c.verdict === "PHANTOM" ||
          c.verdict === "CONTRADICTED" ||
          c.verdict === "UNVERIFIABLE" ||
          Boolean(c.retractionAlert),
      );
    }
    return orderedClaims.filter((c) => c.verdict === verdictFilter);
  }, [orderedClaims, verdictFilter]);

  const selectedClaim =
    (selectedClaimId && auditedClaims[selectedClaimId]) ||
    filteredClaims[0] ||
    orderedClaims[0] ||
    null;

  const acceptedCount = useMemo(
    () => orderedClaims.filter((c) => c.editState === "accepted").length,
    [orderedClaims],
  );

  const signalCounts = useMemo(() => {
    let causal = 0;
    let numericMismatch = 0;
    let guardrails = 0;
    for (const c of orderedClaims) {
      if (c.causalFlag.flagged) causal += 1;
      if (c.numericChecks.some((n) => n.status === "potential_mismatch")) {
        numericMismatch += 1;
      }
      if (c.guardrailApplied) guardrails += 1;
    }
    return { causal, numericMismatch, guardrails };
  }, [orderedClaims]);

  const diffTokens = useMemo(() => {
    if (!selectedClaim?.suggestedRewrite) return [];
    return computeWordDiff(selectedClaim.rawText, selectedClaim.suggestedRewrite);
  }, [selectedClaim]);

  const resetAuditState = () => {
    setExtractedClaims([]);
    setAuditedClaims({});
    setClaimProgress({});
    setSummary(null);
    setErrorMessage(null);
    setSelectedClaimId(null);
    setVerdictFilter("ALL");
    setIsSnapshot(false);
    setStage(null);
  };

  const handleLoadSample = (sampleId: string) => {
    const sample = SAMPLE_DRAFTS.find((s) => s.id === sampleId);
    if (!sample) return;
    setDraftText(sample.text);
    setDraftTitle(sample.title);
    setUploadNotice(null);
    resetAuditState();
  };

  const handleLoadSnapshot = () => {
    const snap = getIllustrativeSnapshot();
    setDraftText(snap.draftText);
    setDraftTitle(snap.draftTitle ?? SAMPLE_DRAFTS[0].title);
    setIsSnapshot(true);
    setErrorMessage(null);
    setStage("done");
    setStatusMessage("Loaded illustrative reference snapshot (non-live preview)");
    const ecs: ExtractedClaim[] = snap.claims.map((c) => ({
      id: c.id,
      rawText: c.rawText,
      normalizedClaim: c.normalizedClaim,
      startIndex: c.startIndex,
      endIndex: c.endIndex,
      causalStrength: c.causalStrength,
      citation: c.citation,
      searchQuery: c.normalizedClaim.slice(0, 60),
      isCheckable: true,
    }));
    const map: Record<string, ClaimAudit> = {};
    for (const c of snap.claims) map[c.id] = c;
    setExtractedClaims(ecs);
    setAuditedClaims(map);
    setSummary(snap.summary);
    setSelectedClaimId(snap.claims[1]?.id ?? snap.claims[0]?.id ?? null);
    setVerdictFilter("ALL");
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setUploadNotice(null);

    if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
      setIsParsingPdf(true);
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/parse-pdf", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "Could not extract PDF text.");
        setDraftText(data.text);
        setDraftTitle(file.name.replace(/\.pdf$/i, ""));
        setUploadNotice(
          `Extracted ${data.text.length.toLocaleString()} chars from ${data.totalPages} PDF page${data.totalPages === 1 ? "" : "s"}${data.truncated ? " (truncated to 12,000 char MVP limit)" : ""}.`,
        );
        resetAuditState();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "Failed to parse PDF.");
      } finally {
        setIsParsingPdf(false);
        e.target.value = "";
      }
      return;
    }

    const text = await file.text();
    setDraftText(text.slice(0, 12000));
    setDraftTitle(file.name.replace(/\.(txt|md|markdown)$/i, ""));
    setUploadNotice(`Loaded ${Math.min(text.length, 12000).toLocaleString()} chars from ${file.name}.`);
    resetAuditState();
    e.target.value = "";
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsRunning(false);
    setStatusMessage("Audit cancelled.");
  };

  const handleRunAudit = async () => {
    if (!draftText.trim() || draftText.trim().length < 20) {
      setErrorMessage("Please enter at least 20 characters of text to audit.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setIsSnapshot(false);
    setStage("extracting");
    setStatusMessage("Connecting to forensic verification pipeline…");
    setErrorMessage(null);
    setExtractedClaims([]);
    setAuditedClaims({});
    setClaimProgress({});
    setSummary(null);
    setSelectedClaimId(null);
    setVerdictFilter("ALL");

    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          draftText,
          draftTitle: draftTitle || "Untitled Draft",
          llmConfig: llmConfig.provider ? llmConfig : undefined,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(errData?.error ?? `Server returned ${res.status}.`);
      }

      if (!res.body) {
        throw new Error("Streaming response body was empty.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let event: StreamEvent;
          try {
            event = JSON.parse(trimmed) as StreamEvent;
          } catch {
            continue;
          }

          if (event.type === "provider") {
            setActiveProvider(event.provider);
          } else if (event.type === "status") {
            setStage(event.stage);
            setStatusMessage(event.message);
          } else if (event.type === "claims_extracted") {
            setExtractedClaims(event.claims);
            setTimeout(() => {
              resultsRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
            }, 120);
          } else if (event.type === "claim_progress") {
            setStage(event.stage);
            setClaimProgress((prev) => ({
              ...prev,
              [event.claimId]: event.message,
            }));
          } else if (event.type === "claim_verified") {
            setAuditedClaims((prev) => ({
              ...prev,
              [event.claim.id]: event.claim,
            }));
            setSelectedClaimId((prev) => prev ?? event.claim.id);
            setStatusMessage(
              `Verified ${event.completed} of ${event.total} claims…`,
            );
          } else if (event.type === "complete") {
            setSummary(event.summary);
            setStage("done");
            setStatusMessage(
              `Completed in ${(event.summary.durationMs / 1000).toFixed(1)}s`,
            );
          } else if (event.type === "error") {
            setErrorMessage(event.message);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to run audit.",
        );
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleEditDecision = (
    claimId: string,
    decision: "accepted" | "rejected" | "pending",
  ) => {
    setAuditedClaims((prev) => {
      const target = prev[claimId];
      if (!target) return prev;
      return {
        ...prev,
        [claimId]: { ...target, editState: decision },
      };
    });
  };

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMarkdown = () => {
    if (!summary) return;
    const md = buildMarkdownReport({
      draftText,
      draftTitle,
      claims: orderedClaims,
      summary,
    });
    downloadBlob(md, "proofline-audit-report.md", "text/markdown;charset=utf-8");
  };

  const handleExportJson = () => {
    if (!summary) return;
    const json = JSON.stringify(
      { draftTitle, draftText, summary, claims: orderedClaims },
      null,
      2,
    );
    downloadBlob(json, "proofline-audit.json", "application/json;charset=utf-8");
  };

  const handleCopyRevised = async () => {
    const revised = applyAcceptedRewrites(draftText, orderedClaims);
    await navigator.clipboard.writeText(revised);
    setCopiedRevised(true);
    setTimeout(() => setCopiedRevised(false), 2000);
  };

  const manuscriptSegments = useMemo(() => {
    if (extractedClaims.length === 0) return null;
    const anchored = extractedClaims
      .map((c, idx) => ({
        claim: c,
        num: idx + 1,
        audit: auditedClaims[c.id],
      }))
      .filter((item) => item.claim.startIndex >= 0 && item.claim.endIndex > item.claim.startIndex)
      .sort((a, b) => a.claim.startIndex - b.claim.startIndex);

    const segments: Array<
      | { kind: "plain"; text: string; key: string }
      | {
          kind: "claim";
          text: string;
          key: string;
          claimId: string;
          num: number;
          audit?: ClaimAudit;
        }
    > = [];

    let cursor = 0;
    for (const item of anchored) {
      if (item.claim.startIndex < cursor) continue;
      if (item.claim.startIndex > cursor) {
        segments.push({
          kind: "plain",
          text: draftText.slice(cursor, item.claim.startIndex),
          key: `p-${cursor}`,
        });
      }
      segments.push({
        kind: "claim",
        text: draftText.slice(item.claim.startIndex, item.claim.endIndex),
        key: item.claim.id,
        claimId: item.claim.id,
        num: item.num,
        audit: item.audit,
      });
      cursor = item.claim.endIndex;
    }
    if (cursor < draftText.length) {
      segments.push({
        kind: "plain",
        text: draftText.slice(cursor),
        key: `p-end-${cursor}`,
      });
    }
    return segments;
  }, [draftText, extractedClaims, auditedClaims]);

  const effectiveProviderLabel = llmConfig.provider
    ? `${llmConfig.provider} · ${llmConfig.model || "custom"}`
    : activeProvider?.available
      ? `${activeProvider.provider} · ${activeProvider.model}`
      : "No LLM connected";

  const providerReady = Boolean(
    (llmConfig.provider && (llmConfig.provider === "ollama" || llmConfig.apiKey)) ||
      activeProvider?.available,
  );

  const stageIndex = stage ? STAGES.findIndex((s) => s.id === stage) : -1;

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#16181d]">
      {/* Header */}
      <header className="no-print sticky top-0 z-30 border-b border-[#e4e0d5] bg-[#f7f5f0]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1d3557] text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <h1 className="font-editorial text-xl font-bold tracking-tight text-[#16181d]">
                  Proofline
                </h1>
                <span className="hidden rounded-full border border-[#d9d4c7] bg-white px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#525763] sm:inline-block">
                  Claim & Citation Forensics
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode toggle */}
            <div className="flex rounded-lg border border-[#ded9cd] bg-[#efece4] p-0.5 text-xs font-medium">
              <button
                onClick={() => setMode("researcher")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                  mode === "researcher"
                    ? "bg-white text-[#16181d] shadow-xs"
                    : "text-[#525763] hover:text-[#16181d]"
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Researcher
              </button>
              <button
                onClick={() => {
                  setMode("educator");
                  if (orderedClaims.length > 0) setVerdictFilter("NEEDS_REVIEW");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                  mode === "educator"
                    ? "bg-white text-[#16181d] shadow-xs"
                    : "text-[#525763] hover:text-[#16181d]"
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" />
                Educator
              </button>
            </div>

            {/* Active Provider Pill */}
            <button
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-white px-2.5 py-1.5 text-xs text-[#30343d] transition hover:border-[#1d3557]/40"
              title="Configure LLM provider"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  providerReady ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span className="max-w-[160px] truncate font-mono-tech text-[11px]">
                {effectiveProviderLabel}
              </span>
              <Settings className="h-3.5 w-3.5 text-[#767b87]" />
            </button>

            <button
              onClick={() => setShowMethodology(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d3557] transition hover:bg-[#f1eee7]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Methodology</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Primary Workspace Tabs */}
        <div className="no-print mb-5 flex flex-wrap items-center gap-2 border-b border-[#e4e0d5] pb-3">
          <button
            onClick={() => setActiveTab("manuscript")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
              activeTab === "manuscript"
                ? "bg-[#1d3557] text-white shadow-xs"
                : "border border-[#ded9cd] bg-white text-[#525763] hover:text-[#16181d]"
            }`}
          >
            <FileText className="h-4 w-4" />
            Manuscript Claim Audit
          </button>
          <button
            onClick={() => setActiveTab("bibtex")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
              activeTab === "bibtex"
                ? "bg-[#1d3557] text-white shadow-xs"
                : "border border-[#ded9cd] bg-white text-[#525763] hover:text-[#16181d]"
            }`}
          >
            <FileCheck2 className="h-4 w-4" />
            BibTeX Reference Verifier
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold uppercase ${
                activeTab === "bibtex"
                  ? "bg-white/20 text-white"
                  : "bg-emerald-50 text-emerald-800"
              }`}
            >
              Zero-LLM
            </span>
          </button>
        </div>

        {activeTab === "bibtex" ? (
          <BibtexPanel />
        ) : (
          <>
            {/* Hero & Draft Composer */}
            <section className="no-print mb-6 rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs sm:p-6">
              <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end">
                <div className="max-w-2xl">
                  <p className="mb-1 font-mono-tech text-[11px] font-medium uppercase tracking-widest text-[#1d3557]">
                    Grounded against OpenAlex · CrossRef · arXiv
                  </p>
                  <h2 className="font-editorial text-2xl font-semibold leading-snug tracking-tight text-[#16181d] sm:text-3xl">
                    Verify every claim and catch hallucinated citations before you publish.
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#525763]">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isParsingPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 font-medium text-[#30343d] hover:bg-[#f1eee7] disabled:opacity-50"
                  >
                    {isParsingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {isParsingPdf ? "Extracting PDF…" : "Upload .pdf / .txt / .md"}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.markdown"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  {draftText && (
                    <button
                      onClick={() => {
                        setDraftText("");
                        setDraftTitle("");
                        setUploadNotice(null);
                        resetAuditState();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[#767b87] hover:bg-[#f1eee7] hover:text-[#16181d]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {uploadNotice && (
                <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  {uploadNotice}
                </div>
              )}

              {/* Sample pills */}
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#767b87]">
                  Try sample:
                </span>
                {SAMPLE_DRAFTS.map((sample) => (
                  <button
                    key={sample.id}
                    onClick={() => handleLoadSample(sample.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      draftTitle === sample.title
                        ? "border-[#1d3557] bg-[#1d3557]/8 text-[#1d3557]"
                        : "border-[#e4e0d5] bg-[#faf9f6] text-[#525763] hover:border-[#1d3557]/40 hover:text-[#16181d]"
                    }`}
                  >
                    {sample.title}
                  </button>
                ))}
              </div>

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={7}
                placeholder="Paste a literature review paragraph, student essay, policy memo, or AI-generated draft with citations (Author, Year; doi:10.xxxx/...)"
                className="font-editorial w-full resize-y rounded-xl border border-[#dcd7cb] bg-[#fcfbf8] p-4 text-[15px] leading-relaxed text-[#16181d] placeholder:text-[#989ca6] focus:border-[#1d3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1d3557]/10"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#767b87]">
                  <span className="font-mono-tech">
                    {draftText.length.toLocaleString()} / 12,000 chars
                  </span>
                  <span>·</span>
                  <span>Transient processing — drafts are never stored server-side.</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleLoadSnapshot}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#ded9cd] bg-[#faf9f6] px-3.5 py-2.5 text-xs font-medium text-[#30343d] transition hover:bg-[#f1eee7] disabled:opacity-50"
                    title="View an illustrative snapshot built from real verified OpenAlex/CrossRef records"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#1d3557]" />
                    Preview Sample Audit
                  </button>

                  {isRunning ? (
                    <button
                      onClick={handleStop}
                      className="inline-flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      Stop Audit
                    </button>
                  ) : (
                    <button
                      onClick={handleRunAudit}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1d3557] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-[#152842] disabled:opacity-50"
                      disabled={!draftText.trim()}
                    >
                      Run Forensic Audit
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {errorMessage && (
                <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                  <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div className="flex-1">
                    <p className="font-medium">{errorMessage}</p>
                    <div className="mt-1.5 flex flex-wrap gap-3 text-xs font-semibold">
                      {!providerReady && (
                        <button
                          onClick={() => setShowSettings(true)}
                          className="underline hover:text-red-950"
                        >
                          Open LLM Provider Settings →
                        </button>
                      )}
                      <button
                        onClick={handleLoadSnapshot}
                        className="underline hover:text-red-950"
                      >
                        Preview Illustrative Snapshot →
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Illustrative Snapshot Banner */}
            {isSnapshot && (
              <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1d3557]/25 bg-[#1d3557]/6 px-4 py-2.5 text-xs text-[#1d3557]">
                <span>
                  <strong>Illustrative Reference Snapshot</strong> — built from real OpenAlex & CrossRef abstracts retrieved during development. Connect a Gemini / OpenAI-compatible key or local Ollama and click{" "}
                  <strong>Run Forensic Audit</strong> for a live AI run.
                </span>
                <button
                  onClick={() => setShowSettings(true)}
                  className="font-semibold underline"
                >
                  Configure LLM →
                </button>
              </div>
            )}

            {/* Live Pipeline Stepper */}
            {(isRunning || stage) && !isSnapshot && (
              <section className="no-print mb-5 rounded-xl border border-[#e4e0d5] bg-white px-4 py-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 sm:gap-4">
                    {STAGES.map((st, idx) => {
                      const done =
                        stage === "done" || (stageIndex > idx && stageIndex !== -1);
                      const active = isRunning && stage === st.id;
                      return (
                        <div
                          key={st.id}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            active
                              ? "text-[#1d3557]"
                              : done
                                ? "text-emerald-700"
                                : "text-[#9095a1]"
                          }`}
                        >
                          {done ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : active ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <span className="h-2 w-2 rounded-full bg-[#d6d1c6]" />
                          )}
                          <span>{st.label}</span>
                        </div>
                      );
                    })}
                  </div>
                  <span className="font-mono-tech text-[11px] text-[#525763]">
                    {statusMessage}
                  </span>
                </div>
              </section>
            )}

            {/* Educator Anti-Weaponization Notice */}
            {mode === "educator" && (
              <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <strong className="font-semibold">
                    Educator Triage Mode — Human Review Required:
                  </strong>{" "}
                  Automated flags highlight claims that need quick manual verification against primary PDFs. Never treat a <em>Phantom</em>, <em>Overclaimed</em>, or <em>Unverifiable</em> label as standalone proof of academic misconduct or AI misuse.
                </div>
              </div>
            )}

            {/* Audit Workspace */}
            {(extractedClaims.length > 0 || summary) && (
              <div ref={resultsRef} className="space-y-5">
                {/* Integrity Summary Strip + Visual Verdict Bar */}
                <section className="print-full rounded-2xl border border-[#e4e0d5] bg-white p-4 shadow-xs sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-6">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wider text-[#767b87]">
                          Integrity Score
                        </p>
                        <div className="flex items-baseline gap-1.5">
                          <span
                            className={`font-editorial text-3xl font-bold tabular-nums ${
                              !summary || summary.integrityScore === null
                                ? "text-[#9095a1]"
                                : summary.integrityScore >= 80
                                  ? "text-emerald-700"
                                  : summary.integrityScore >= 55
                                    ? "text-amber-700"
                                    : "text-red-700"
                            }`}
                          >
                            {summary
                              ? summary.integrityScore === null
                                ? "—"
                                : summary.integrityScore
                              : "…"}
                          </span>
                          <span className="text-xs text-[#767b87]">/ 100</span>
                        </div>
                      </div>

                      <div className="h-9 w-px bg-[#ece8de]" />

                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wider text-[#767b87]">
                          Open-Index Coverage
                        </p>
                        <p className="font-editorial text-2xl font-semibold tabular-nums text-[#16181d]">
                          {summary
                            ? `${summary.verificationCoverage}%`
                            : `${orderedClaims.length}/${extractedClaims.length}`}
                        </p>
                      </div>

                      <div className="hidden h-9 w-px bg-[#ece8de] sm:block" />

                      <div className="hidden flex-wrap gap-3 text-[11px] text-[#525763] sm:flex">
                        <div>
                          <span className="block font-mono-tech text-sm font-semibold text-[#16181d]">
                            {signalCounts.causal}
                          </span>
                          Causal flags
                        </div>
                        <div>
                          <span className="block font-mono-tech text-sm font-semibold text-[#16181d]">
                            {signalCounts.numericMismatch}
                          </span>
                          Stat mismatches
                        </div>
                        <div>
                          <span className="block font-mono-tech text-sm font-semibold text-[#1d3557]">
                            {signalCounts.guardrails}
                          </span>
                          Guardrail hits
                        </div>
                      </div>

                      {summary && summary.retractedCount > 0 && (
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3 py-1 text-xs font-semibold text-red-900">
                          <AlertOctagon className="h-3.5 w-3.5 text-red-600" />
                          {summary.retractedCount} Retracted{" "}
                          {summary.retractedCount === 1 ? "Source" : "Sources"}
                        </div>
                      )}
                    </div>

                    {/* Export Actions */}
                    <div className="no-print flex flex-wrap items-center gap-2">
                      {acceptedCount > 0 && (
                        <button
                          onClick={handleCopyRevised}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                        >
                          {copiedRevised ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedRevised
                            ? "Copied Revised Draft"
                            : `Copy Revised (${acceptedCount})`}
                        </button>
                      )}
                      <button
                        onClick={handleExportMarkdown}
                        disabled={!summary}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#30343d] hover:bg-[#f1eee7] disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Report .md
                      </button>
                      <button
                        onClick={handleExportJson}
                        disabled={!summary}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#30343d] hover:bg-[#f1eee7] disabled:opacity-40"
                      >
                        <FileJson className="h-3.5 w-3.5" />
                        JSON
                      </button>
                      <button
                        onClick={() => window.print()}
                        disabled={!summary}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#30343d] hover:bg-[#f1eee7] disabled:opacity-40"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print
                      </button>
                    </div>
                  </div>

                  {/* Proportional Stacked Verdict Distribution Bar */}
                  {orderedClaims.length > 0 && (
                    <div className="mt-4">
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#ece8de]">
                        {(
                          [
                            "VERIFIED",
                            "OVERCLAIMED",
                            "CONTRADICTED",
                            "PHANTOM",
                            "UNVERIFIABLE",
                          ] as Verdict[]
                        ).map((v) => {
                          const count = orderedClaims.filter((c) => c.verdict === v).length;
                          if (count === 0) return null;
                          const pct = (count / orderedClaims.length) * 100;
                          return (
                            <div
                              key={v}
                              style={{ width: `${pct}%` }}
                              title={`${VERDICT_META[v].label}: ${count} (${Math.round(pct)}%)`}
                              className={`${VERDICT_META[v].dot} transition-all duration-500`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Filter Chips */}
                  <div className="no-print mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#efece4] pt-3">
                    <button
                      onClick={() => setVerdictFilter("ALL")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        verdictFilter === "ALL"
                          ? "bg-[#1d3557] text-white"
                          : "bg-[#f4f1ea] text-[#525763] hover:bg-[#e8e4da]"
                      }`}
                    >
                      All ({orderedClaims.length})
                    </button>
                    <button
                      onClick={() => setVerdictFilter("NEEDS_REVIEW")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        verdictFilter === "NEEDS_REVIEW"
                          ? "bg-red-800 text-white"
                          : "bg-[#f4f1ea] text-[#525763] hover:bg-[#e8e4da]"
                      }`}
                    >
                      Needs Human Review (
                      {
                        orderedClaims.filter(
                          (c) =>
                            c.verdict === "PHANTOM" ||
                            c.verdict === "CONTRADICTED" ||
                            c.verdict === "UNVERIFIABLE" ||
                            Boolean(c.retractionAlert),
                        ).length
                      }
                      )
                    </button>
                    {(
                      [
                        "VERIFIED",
                        "OVERCLAIMED",
                        "CONTRADICTED",
                        "PHANTOM",
                        "UNVERIFIABLE",
                      ] as Verdict[]
                    ).map((v) => {
                      const count = orderedClaims.filter((c) => c.verdict === v).length;
                      if (count === 0) return null;
                      const meta = VERDICT_META[v];
                      return (
                        <button
                          key={v}
                          onClick={() => setVerdictFilter(v)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                            verdictFilter === v
                              ? `${meta.bg} ${meta.text} ${meta.border} ring-2 ${meta.ring}`
                              : "border-transparent bg-[#f4f1ea] text-[#525763] hover:bg-[#e8e4da]"
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                          {meta.short} ({count})
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Split-Pane Forensic Desk */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Left: Annotated Manuscript */}
                  <div className="lg:col-span-6">
                    <div className="rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs sm:p-6">
                      <div className="mb-3 flex items-center justify-between border-b border-[#efece4] pb-3">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[#1d3557]" />
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#30343d]">
                            Annotated Manuscript
                          </h3>
                        </div>
                        <span className="text-[11px] text-[#767b87]">
                          Click any highlighted claim to inspect
                        </span>
                      </div>

                      <div className="font-editorial whitespace-pre-wrap text-[15.5px] leading-[1.85] text-[#22252c]">
                        {manuscriptSegments ? (
                          manuscriptSegments.map((seg) => {
                            if (seg.kind === "plain") {
                              return <span key={seg.key}>{seg.text}</span>;
                            }
                            const audit = seg.audit;
                            const isSelected = selectedClaim?.id === seg.claimId;
                            if (!audit) {
                              return (
                                <span
                                  key={seg.key}
                                  className="animate-pulse-soft rounded border-b-2 border-[#b9b2a4] bg-[#efece4] px-0.5"
                                >
                                  <sup className="mr-0.5 font-mono-tech text-[10px] font-semibold text-[#525763]">
                                    [{seg.num}]
                                  </sup>
                                  {seg.text}
                                </span>
                              );
                            }
                            const meta = VERDICT_META[audit.verdict];
                            return (
                              <button
                                key={seg.key}
                                type="button"
                                onClick={() => setSelectedClaimId(seg.claimId)}
                                className={`inline cursor-pointer rounded px-0.5 text-left transition ${meta.highlightBg} ${meta.highlightBorder} ${
                                  isSelected ? `ring-2 ${meta.ring}` : ""
                                }`}
                              >
                                <sup className="mr-0.5 font-mono-tech text-[10px] font-bold opacity-80">
                                  {seg.num}
                                </sup>
                                {audit.editState === "accepted" && audit.suggestedRewrite
                                  ? audit.suggestedRewrite
                                  : seg.text}
                              </button>
                            );
                          })
                        ) : (
                          <span>{draftText}</span>
                        )}
                      </div>

                      {/* Quick Claim Index */}
                      <div className="mt-5 border-t border-[#efece4] pt-4">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#767b87]">
                          Claims Queue ({filteredClaims.length})
                        </p>
                        <div className="space-y-1.5">
                          {extractedClaims.map((ec, idx) => {
                            const audit = auditedClaims[ec.id];
                            if (
                              audit &&
                              verdictFilter !== "ALL" &&
                              !filteredClaims.some((fc) => fc.id === audit.id)
                            ) {
                              return null;
                            }
                            const isSelected = selectedClaim?.id === ec.id;
                            return (
                              <button
                                key={ec.id}
                                onClick={() => audit && setSelectedClaimId(ec.id)}
                                disabled={!audit}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                                  isSelected
                                    ? "border-[#1d3557] bg-[#1d3557]/5"
                                    : "border-[#ece8de] bg-[#faf9f6] hover:bg-[#f1eee7]"
                                }`}
                              >
                                <span className="line-clamp-1 flex-1 text-[#30343d]">
                                  <span className="mr-1.5 font-mono-tech font-semibold text-[#767b87]">
                                    {idx + 1}.
                                  </span>
                                  {ec.rawText}
                                </span>
                                {audit ? (
                                  <VerdictBadge verdict={audit.verdict} compact />
                                ) : (
                                  <span className="inline-flex shrink-0 items-center gap-1 font-mono-tech text-[10px] text-[#767b87]">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    {claimProgress[ec.id]?.slice(0, 18) || "pending"}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Forensic Claim Inspector */}
                  <div className="lg:col-span-6">
                    {selectedClaim ? (
                      <div className="sticky top-[74px] space-y-4 rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs sm:p-6">
                        {/* Verdict Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#efece4] pb-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <VerdictBadge verdict={selectedClaim.verdict} />
                              <span className="rounded-full bg-[#f4f1ea] px-2 py-0.5 font-mono-tech text-[10px] font-medium uppercase text-[#525763]">
                                {selectedClaim.confidence} confidence
                              </span>
                              <span className="rounded-full bg-[#f4f1ea] px-2 py-0.5 font-mono-tech text-[10px] uppercase text-[#525763]">
                                {selectedClaim.causalStrength}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#767b87]">
                              {VERDICT_META[selectedClaim.verdict].description}
                            </p>
                          </div>
                          <span className="font-mono-tech text-[11px] text-[#767b87]">
                            {selectedClaim.candidatesChecked} records checked
                          </span>
                        </div>

                        {/* Interactive Evidence Trace Strip */}
                        <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[#efece4] bg-[#faf9f6] px-3 py-2 font-mono-tech text-[10px]">
                          <span className="shrink-0 rounded bg-white px-2 py-1 font-semibold text-[#16181d] shadow-2xs">
                            Claim
                          </span>
                          <span className="text-[#989ca6]">→</span>
                          <span
                            className={`shrink-0 rounded px-2 py-1 font-semibold ${
                              selectedClaim.evidenceSource
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-rose-50 text-rose-800"
                            }`}
                          >
                            {selectedClaim.apisQueried.join("/") || "indexes"} (
                            {selectedClaim.evidenceSource ? "Matched" : "0 hits"})
                          </span>
                          <span className="text-[#989ca6]">→</span>
                          <span
                            className={`shrink-0 rounded px-2 py-1 font-semibold ${
                              selectedClaim.guardrailApplied
                                ? "bg-amber-50 text-amber-900"
                                : "bg-emerald-50 text-emerald-800"
                            }`}
                          >
                            {selectedClaim.guardrailApplied ? "Guardrail Fired" : "Checks Clear"}
                          </span>
                          <span className="text-[#989ca6]">→</span>
                          <span
                            className={`shrink-0 rounded px-2 py-1 font-semibold ${VERDICT_META[selectedClaim.verdict].bg} ${VERDICT_META[selectedClaim.verdict].text}`}
                          >
                            {VERDICT_META[selectedClaim.verdict].short}
                          </span>
                        </div>

                        {/* Retraction Banner */}
                        {selectedClaim.retractionAlert && (
                          <div className="flex items-start gap-2.5 rounded-xl border-2 border-red-400 bg-red-50 p-3.5 text-xs leading-relaxed text-red-950">
                            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                            <div>
                              <strong className="block font-bold uppercase tracking-wide text-red-800">
                                Formal Retraction Detected
                              </strong>
                              {selectedClaim.retractionAlert}
                            </div>
                          </div>
                        )}

                        {/* Rationale */}
                        <div>
                          <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#767b87]">
                            Forensic Rationale
                          </h4>
                          <p className="text-sm leading-relaxed text-[#22252c]">
                            {selectedClaim.rationale}
                          </p>
                        </div>

                        {/* Deterministic Guardrail Callout */}
                        {selectedClaim.guardrailApplied && (
                          <div className="flex items-start gap-2 rounded-xl border border-[#1d3557]/20 bg-[#1d3557]/5 px-3 py-2.5 text-xs text-[#1d3557]">
                            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              <strong>Deterministic guardrail:</strong>{" "}
                              {selectedClaim.guardrailApplied}
                            </span>
                          </div>
                        )}

                        {/* Abstention Note */}
                        {selectedClaim.abstentionReason && (
                          <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                            <strong className="text-slate-900">
                              Why Proofline abstained:
                            </strong>{" "}
                            {selectedClaim.abstentionReason}
                          </div>
                        )}

                        {/* Verbatim Evidence Quote & Source Card */}
                        {selectedClaim.evidenceSource && (
                          <div className="rounded-xl border border-[#e4e0d5] bg-[#faf9f6] p-4">
                            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                              <div className="flex-1">
                                <span className="mb-1 inline-block rounded bg-[#e9e5db] px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold uppercase text-[#30343d]">
                                  {selectedClaim.evidenceSource.sourceApi}
                                </span>
                                <h4 className="font-editorial text-[15px] font-semibold leading-snug text-[#16181d]">
                                  {selectedClaim.evidenceSource.title}
                                </h4>
                                <p className="mt-0.5 text-xs text-[#525763]">
                                  {selectedClaim.evidenceSource.authors
                                    .slice(0, 4)
                                    .join(", ") || "Unknown authors"}
                                  {selectedClaim.evidenceSource.year
                                    ? ` · ${selectedClaim.evidenceSource.year}`
                                    : ""}
                                  {selectedClaim.evidenceSource.venue
                                    ? ` · ${selectedClaim.evidenceSource.venue}`
                                    : ""}
                                </p>
                              </div>
                              {selectedClaim.evidenceSource.url && (
                                <a
                                  href={selectedClaim.evidenceSource.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#d6d1c6] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d3557] hover:bg-[#f1eee7]"
                                >
                                  Open
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>

                            {/* Bibliographic match meter */}
                            <div className="mb-3 space-y-1">
                              <div className="flex items-center justify-between font-mono-tech text-[10px] text-[#525763]">
                                <span>
                                  Bibliographic Match:{" "}
                                  {Math.round(
                                    selectedClaim.evidenceSource.match.compositeScore *
                                      100,
                                  )}
                                  %
                                </span>
                                <span>
                                  DOI:{" "}
                                  {selectedClaim.evidenceSource.match.doiExact
                                    ? "EXACT"
                                    : selectedClaim.evidenceSource.doi ?? "none"}
                                  {selectedClaim.evidenceSource.citedByCount !== null
                                    ? ` · ${selectedClaim.evidenceSource.citedByCount.toLocaleString()} citations`
                                    : ""}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e4e0d5]">
                                <div
                                  className={`h-full rounded-full ${
                                    selectedClaim.evidenceSource.match.compositeScore >=
                                    0.7
                                      ? "bg-emerald-600"
                                      : selectedClaim.evidenceSource.match
                                            .compositeScore >= 0.45
                                        ? "bg-amber-500"
                                        : "bg-rose-600"
                                  }`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round(
                                        selectedClaim.evidenceSource.match
                                          .compositeScore * 100,
                                      ),
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>

                            {selectedClaim.verbatimQuote ? (
                              <blockquote className="font-editorial border-l-2 border-[#1d3557] pl-3 text-[13.5px] italic leading-relaxed text-[#2d3139]">
                                &ldquo;{selectedClaim.verbatimQuote}&rdquo;
                              </blockquote>
                            ) : selectedClaim.evidenceSource.abstract ? (
                              <p className="line-clamp-4 font-editorial text-[12.5px] leading-relaxed text-[#525763]">
                                {selectedClaim.evidenceSource.abstract}
                              </p>
                            ) : (
                              <p className="text-xs italic text-[#767b87]">
                                No open-access abstract available for this record.
                              </p>
                            )}
                          </div>
                        )}

                        {/* Deterministic Signal Checks */}
                        {(selectedClaim.numericChecks.length > 0 ||
                          selectedClaim.causalFlag.flagged ||
                          selectedClaim.metadataWarnings.length > 0) && (
                          <div className="space-y-2">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#767b87]">
                              Deterministic Signals
                            </h4>
                            {selectedClaim.metadataWarnings.map((w, i) => (
                              <div
                                key={`mw-${i}`}
                                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                              >
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                                <span>{w}</span>
                              </div>
                            ))}
                            {selectedClaim.causalFlag.flagged && (
                              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                                <span>
                                  <strong>Causal overreach:</strong>{" "}
                                  {selectedClaim.causalFlag.note}
                                </span>
                              </div>
                            )}
                            {selectedClaim.numericChecks.map((nc, i) => (
                              <div
                                key={`nc-${i}`}
                                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                                  nc.status === "matched"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                                    : nc.status === "potential_mismatch"
                                      ? "border-red-200 bg-red-50 text-red-900"
                                      : "border-slate-200 bg-slate-50 text-slate-700"
                                }`}
                              >
                                <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold uppercase">
                                  {nc.token}
                                </span>
                                <span className="flex-1">{nc.note}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Human-in-the-loop Suggested Rewrite with Word-Level Diff */}
                        {selectedClaim.suggestedRewrite && (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-900">
                                Suggested Faithful Rewrite
                              </h4>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => setShowDiff((d) => !d)}
                                  className="rounded-md border border-emerald-300/80 bg-white px-2 py-0.5 font-mono-tech text-[10px] font-medium text-emerald-900 hover:bg-emerald-50"
                                >
                                  {showDiff ? "Clean View" : "Redline Diff"}
                                </button>
                                {selectedClaim.editState !== "pending" && (
                                  <span className="rounded-full bg-white px-2 py-0.5 font-mono-tech text-[10px] font-semibold uppercase text-emerald-800">
                                    {selectedClaim.editState}
                                  </span>
                                )}
                              </div>
                            </div>

                            {showDiff ? (
                              <p className="font-editorial text-[13.5px] leading-relaxed text-[#16181d]">
                                {diffTokens.map((tok, idx) =>
                                  tok.type === "removed" ? (
                                    <del
                                      key={idx}
                                      className="rounded bg-red-100/90 px-0.5 text-red-900 line-through decoration-red-500"
                                    >
                                      {tok.value}
                                    </del>
                                  ) : tok.type === "added" ? (
                                    <ins
                                      key={idx}
                                      className="rounded bg-emerald-200/75 px-0.5 font-medium text-emerald-950 no-underline"
                                    >
                                      {tok.value}
                                    </ins>
                                  ) : (
                                    <span key={idx}>{tok.value}</span>
                                  ),
                                )}
                              </p>
                            ) : (
                              <p className="font-editorial text-[14px] leading-relaxed text-[#16181d]">
                                {selectedClaim.suggestedRewrite}
                              </p>
                            )}

                            <div className="no-print mt-3 flex flex-wrap items-center gap-2">
                              <button
                                onClick={() =>
                                  handleEditDecision(selectedClaim.id, "accepted")
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                                  selectedClaim.editState === "accepted"
                                    ? "bg-emerald-700 text-white"
                                    : "border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100"
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                                Accept Rewrite
                              </button>
                              <button
                                onClick={() =>
                                  handleEditDecision(selectedClaim.id, "rejected")
                                }
                                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                                  selectedClaim.editState === "rejected"
                                    ? "bg-slate-700 text-white"
                                    : "border border-[#d8d3c8] bg-white text-[#525763] hover:bg-[#f1eee7]"
                                }`}
                              >
                                Keep Original
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Counter-Evidence & Newer Reviews */}
                        {selectedClaim.counterEvidence.length > 0 && (
                          <div className="border-t border-[#efece4] pt-4">
                            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#767b87]">
                              Newer Reviews & Follow-Up Literature
                            </h4>
                            <div className="space-y-2">
                              {selectedClaim.counterEvidence.map((item, idx) => (
                                <div
                                  key={idx}
                                  className="rounded-lg border border-[#e4e0d5] bg-[#faf9f6] p-3 text-xs"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="font-editorial font-semibold text-[#16181d]">
                                      {item.title}
                                    </p>
                                    {item.url && (
                                      <a
                                        href={item.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="shrink-0 text-[#1d3557] hover:underline"
                                        aria-label="Open follow-up paper"
                                      >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                      </a>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-[#767b87]">
                                    {item.authors.join(", ")}
                                    {item.year ? ` · ${item.year}` : ""}
                                    {item.citedByCount !== null
                                      ? ` · ${item.citedByCount.toLocaleString()} citations`
                                      : ""}
                                  </p>
                                  {item.abstractSnippet && (
                                    <p className="mt-1 line-clamp-2 text-[#525763]">
                                      {item.abstractSnippet}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-[#d9d4c7] bg-white/70 p-6 text-center text-sm text-[#767b87]">
                        <VerdictIcon
                          verdict="UNVERIFIABLE"
                          className="mb-2 h-6 w-6 text-[#989ca6]"
                        />
                        <p>
                          {isRunning
                            ? "Streaming live claim audits from scholarly indexes…"
                            : "Select a claim from the manuscript to inspect its evidence trail."}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <MethodologyModal
        open={showMethodology}
        onClose={() => setShowMethodology(false)}
        provider={activeProvider ?? serverProvider}
      />
      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        serverProvider={serverProvider}
        config={llmConfig}
        onSave={setLlmConfig}
      />
    </div>
  );
}
