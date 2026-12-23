"use client";

import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileQuestion,
  HelpCircle,
  Loader2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { SAMPLE_BIBTEX, type BibAuditItem, type BibStatus } from "@/lib/bibtex";

interface BibResponse {
  total: number;
  counts: Record<BibStatus, number>;
  durationMs: number;
  items: BibAuditItem[];
  cleanedBibtex: string;
}

const STATUS_STYLES: Record<
  BibStatus,
  { label: string; bg: string; text: string; border: string; bar: string }
> = {
  VERIFIED: {
    label: "Verified",
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    border: "border-emerald-200",
    bar: "bg-emerald-600",
  },
  METADATA_MISMATCH: {
    label: "Metadata Mismatch",
    bg: "bg-amber-50",
    text: "text-amber-900",
    border: "border-amber-200",
    bar: "bg-amber-500",
  },
  RETRACTED: {
    label: "Retracted",
    bg: "bg-red-50",
    text: "text-red-900",
    border: "border-red-300",
    bar: "bg-red-600",
  },
  PHANTOM: {
    label: "Phantom / Not Found",
    bg: "bg-rose-50",
    text: "text-rose-900",
    border: "border-rose-300",
    bar: "bg-rose-700",
  },
  AMBIGUOUS: {
    label: "Needs Review",
    bg: "bg-slate-100",
    text: "text-slate-700",
    border: "border-slate-300",
    bar: "bg-slate-500",
  },
};

function StatusIcon({ status }: { status: BibStatus }) {
  switch (status) {
    case "VERIFIED":
      return <CheckCircle2 className="h-3.5 w-3.5" />;
    case "METADATA_MISMATCH":
      return <AlertTriangle className="h-3.5 w-3.5" />;
    case "RETRACTED":
      return <AlertOctagon className="h-3.5 w-3.5" />;
    case "PHANTOM":
      return <FileQuestion className="h-3.5 w-3.5" />;
    case "AMBIGUOUS":
      return <HelpCircle className="h-3.5 w-3.5" />;
  }
}

export default function BibtexPanel() {
  const [bibtex, setBibtex] = useState(SAMPLE_BIBTEX);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BibResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBibtex(text.slice(0, 40000));
    setResult(null);
    e.target.value = "";
  };

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bibtex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bibtex }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setResult(data as BibResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify bibliography.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadClean = () => {
    if (!result?.cleanedBibtex) return;
    const blob = new Blob([result.cleanedBibtex], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "verified-cleaned.bib";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyClean = async () => {
    if (!result?.cleanedBibtex) return;
    await navigator.clipboard.writeText(result.cleanedBibtex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="mb-1 font-mono-tech text-[11px] font-medium uppercase tracking-widest text-emerald-700">
              100% Deterministic · Zero LLM Key Needed
            </p>
            <h2 className="font-editorial text-2xl font-semibold tracking-tight text-[#16181d] sm:text-3xl">
              Audit your entire <code className="font-mono-tech text-xl">.bib</code> file in seconds.
            </h2>
            <p className="mt-1 text-sm text-[#525763]">
              Verifies DOIs, years, authors, and formal retraction flags directly against live OpenAlex, CrossRef, and arXiv indexes, then exports a cleaned <code className="font-mono-tech text-xs">.bib</code> file.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#30343d] hover:bg-[#f1eee7]"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload .bib
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".bib,.txt"
              className="hidden"
              onChange={handleUpload}
            />
          </div>
        </div>

        <textarea
          value={bibtex}
          onChange={(e) => setBibtex(e.target.value)}
          rows={11}
          spellCheck={false}
          placeholder="@article{key, title={...}, author={...}, year={2024}, doi={10.xxxx/...}}"
          className="font-mono-tech w-full resize-y rounded-xl border border-[#dcd7cb] bg-[#fcfbf8] p-4 text-[12.5px] leading-relaxed text-[#16181d] focus:border-[#1d3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1d3557]/10"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono-tech text-[11px] text-[#767b87]">
            Up to 20 entries per batch · Sample includes 1 valid, 1 wrong-year, 1 retracted Lancet paper, and 1 phantom DOI.
          </span>
          <button
            onClick={handleVerify}
            disabled={loading || !bibtex.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1d3557] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-[#152842] disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking Scholarly Indexes…
              </>
            ) : (
              <>
                Verify Bibliography Live
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
            {error}
          </div>
        )}
      </section>

      {result && (
        <section className="space-y-4">
          {/* Summary + Proportional Bar */}
          <div className="rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#767b87]">
                  Bibliography Verification Summary
                </p>
                <p className="font-editorial text-xl font-semibold text-[#16181d]">
                  {result.total} entries checked live in{" "}
                  <span className="font-mono-tech text-base">
                    {(result.durationMs / 1000).toFixed(1)}s
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleCopyClean}
                  disabled={!result.cleanedBibtex}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded9cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#30343d] hover:bg-[#f1eee7] disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? "Copied!" : "Copy Cleaned .bib"}
                </button>
                <button
                  onClick={handleDownloadClean}
                  disabled={!result.cleanedBibtex}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Clean .bib
                </button>
              </div>
            </div>

            <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-[#ece8de]">
              {(Object.keys(STATUS_STYLES) as BibStatus[]).map((st) => {
                const count = result.counts[st];
                if (count === 0) return null;
                const pct = (count / result.total) * 100;
                return (
                  <div
                    key={st}
                    style={{ width: `${pct}%` }}
                    title={`${STATUS_STYLES[st].label}: ${count}`}
                    className={`${STATUS_STYLES[st].bar} transition-all`}
                  />
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {(Object.keys(STATUS_STYLES) as BibStatus[]).map((st) => {
                const count = result.counts[st];
                if (count === 0) return null;
                const s = STATUS_STYLES[st];
                return (
                  <span
                    key={st}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${s.bg} ${s.text} ${s.border}`}
                  >
                    <StatusIcon status={st} />
                    {s.label}: {count}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Entry Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {result.items.map((item) => {
              const s = STATUS_STYLES[item.status];
              return (
                <article
                  key={item.entry.key}
                  className="flex flex-col justify-between rounded-2xl border border-[#e4e0d5] bg-white p-5 shadow-xs"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tech text-[11px] font-semibold text-[#1d3557]">
                          @{item.entry.entryType}&#123;{item.entry.key}&#125;
                        </span>
                        <h3 className="font-editorial mt-0.5 text-[15.5px] font-semibold leading-snug text-[#16181d]">
                          {item.entry.title || "Untitled entry"}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#525763]">
                          {item.entry.authors.slice(0, 3).join(", ") || "Unknown author"}
                          {item.entry.year ? ` · ${item.entry.year}` : ""}
                          {item.entry.doi ? ` · ${item.entry.doi}` : ""}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${s.bg} ${s.text} ${s.border}`}
                      >
                        <StatusIcon status={item.status} />
                        {s.label}
                      </span>
                    </div>

                    {item.issues.length > 0 && (
                      <ul className="space-y-1.5">
                        {item.issues.map((issue, i) => (
                          <li
                            key={i}
                            className={`rounded-lg border px-3 py-2 text-xs ${s.bg} ${s.text} ${s.border}`}
                          >
                            {issue}
                          </li>
                        ))}
                      </ul>
                    )}

                    {item.evidence && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#efece4] bg-[#faf9f6] px-3 py-2 text-xs text-[#525763]">
                        <span className="truncate">
                          Matched ({item.evidence.sourceApi.toUpperCase()}):{" "}
                          <strong className="text-[#16181d]">
                            {item.evidence.year ?? "n.d."}
                          </strong>{" "}
                          · Match{" "}
                          {Math.round(item.evidence.match.compositeScore * 100)}%
                          {item.evidence.citedByCount !== null
                            ? ` · ${item.evidence.citedByCount.toLocaleString()} citations`
                            : ""}
                        </span>
                        {item.evidence.url && (
                          <a
                            href={item.evidence.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 font-medium text-[#1d3557] hover:underline"
                          >
                            Source
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {item.correctedBibtex && item.status === "METADATA_MISMATCH" && (
                    <pre className="font-mono-tech mt-3 overflow-x-auto rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-[11px] leading-relaxed text-emerald-950">
                      {item.correctedBibtex}
                    </pre>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
