"use client";

import { ShieldCheck, X } from "lucide-react";
import type { ActiveProviderInfo } from "@/lib/types";

export default function MethodologyModal({
  open,
  onClose,
  provider,
}: {
  open: boolean;
  onClose: () => void;
  provider: ActiveProviderInfo | null;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#e4e0d5] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-[#efece4] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1d3557]/10 text-[#1d3557]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-editorial text-xl font-semibold text-[#16181d]">
                Methodology & Responsible AI Disclosure
              </h2>
              <p className="text-xs text-[#525763]">
                How Proofline computes verdicts, where it abstains, and its known limits
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#525763] hover:bg-[#f1eee7] hover:text-[#16181d]"
            aria-label="Close methodology modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 text-sm leading-relaxed text-[#30343d]">
          <section>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#1d3557]">
              1. Hybrid Architecture (Deterministic + Grounded AI)
            </h3>
            <p className="mb-2">
              Proofline never asks an LLM whether a paper &ldquo;sounds real&rdquo; from memory. Every claim goes through a four-stage verifiable pipeline:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-[#525763]">
              <li>
                <strong className="text-[#16181d]">Claim Extraction:</strong> Splits prose into atomic factual assertions and extracts citations using structured LLM output backed by a regex DOI/arXiv/author-year safety net.
              </li>
              <li>
                <strong className="text-[#16181d]">Live Retrieval:</strong> Concurrently queries <strong>OpenAlex</strong>, <strong>CrossRef</strong>, and <strong>arXiv</strong> (no API key required) to verify existence, reconstruct abstracts, and check retraction flags.
              </li>
              <li>
                <strong className="text-[#16181d]">Deterministic Guardrails:</strong> Computes bibliographic match scores (DOI, author surname overlap, year delta, title Jaccard similarity), compares percentages/p-values/sample sizes, and detects causal overreach against hedged abstract phrasing.
              </li>
              <li>
                <strong className="text-[#16181d]">Grounded Entailment & Counter-Evidence:</strong> Evaluates the claim strictly against retrieved abstract text, verifies quoted excerpts exist verbatim in the abstract, and searches OpenAlex for newer systematic reviews.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#1d3557]">
              2. Scoring Formula & Honest Abstention
            </h3>
            <div className="rounded-xl border border-[#e4e0d5] bg-[#faf9f6] p-3 font-mono-tech text-[12px] text-[#30343d]">
              VERIFIED = 100 · OVERCLAIMED = 55 · CONTRADICTED / RETRACTED = 10 · PHANTOM = 0
              <br />
              UNVERIFIABLE = excluded from score denominator (reported separately as Coverage %)
            </div>
            <p className="mt-2 text-[13px] text-[#525763]">
              When a cited paper lacks an open-access abstract or returns an ambiguous match, a deterministic guardrail overrides the model to <strong className="text-[#16181d]">UNVERIFIABLE</strong> rather than guessing.
            </p>
          </section>

          <section>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#1d3557]">
              3. Active Model & Privacy Pledge
            </h3>
            <p className="text-[13px] text-[#525763]">
              Current provider:{" "}
              <strong className="text-[#16181d]">
                {provider?.available
                  ? `${provider.provider} / ${provider.model} (${provider.endpointLabel})`
                  : "Not connected"}
              </strong>
              . Submitted drafts are processed transiently in memory during the request and are not saved to any server database. User-supplied API keys live only in browser session memory and are forwarded ephemerally per request.
            </p>
          </section>

          <section className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-[13px] text-amber-950">
            <strong className="block font-semibold">
              Known Limitations & Anti-Weaponization Notice
            </strong>
            Proofline evaluates open metadata and abstracts only — not full paywalled PDFs, tables, or appendices. A &ldquo;Phantom&rdquo; or &ldquo;Ungrounded&rdquo; flag can occur for brand-new preprints, books, non-indexed regional journals, or stats located only inside a full paper. Always verify manually before accusing an author or student of misconduct.
          </section>
        </div>
      </div>
    </div>
  );
}
