"use client";

import {
  AlertTriangle,
  CheckCircle2,
  FileQuestion,
  HelpCircle,
  XCircle,
} from "lucide-react";
import type { Verdict } from "@/lib/types";

export const VERDICT_META: Record<
  Verdict,
  {
    label: string;
    short: string;
    bg: string;
    text: string;
    border: string;
    highlightBg: string;
    highlightBorder: string;
    ring: string;
    dot: string;
    description: string;
  }
> = {
  VERIFIED: {
    label: "Verified",
    short: "Verified",
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    border: "border-emerald-200",
    highlightBg: "bg-emerald-100/70 hover:bg-emerald-100",
    highlightBorder: "border-b-2 border-emerald-600",
    ring: "ring-emerald-600/30",
    dot: "bg-emerald-600",
    description: "Source exists and abstract directly supports the claim.",
  },
  OVERCLAIMED: {
    label: "Overclaimed",
    short: "Overclaimed",
    bg: "bg-amber-50",
    text: "text-amber-900",
    border: "border-amber-200",
    highlightBg: "bg-amber-100/75 hover:bg-amber-100",
    highlightBorder: "border-b-2 border-amber-500",
    ring: "ring-amber-500/35",
    dot: "bg-amber-500",
    description:
      "Related source exists, but draft exaggerates causality, scope, or figures.",
  },
  CONTRADICTED: {
    label: "Contradicted",
    short: "Contradicted",
    bg: "bg-red-50",
    text: "text-red-900",
    border: "border-red-200",
    highlightBg: "bg-red-100/75 hover:bg-red-100",
    highlightBorder: "border-b-2 border-red-600",
    ring: "ring-red-600/30",
    dot: "bg-red-600",
    description:
      "Abstract refutes the claim or the cited paper has been formally retracted.",
  },
  PHANTOM: {
    label: "Phantom Citation",
    short: "Phantom",
    bg: "bg-rose-50",
    text: "text-rose-900",
    border: "border-rose-300",
    highlightBg: "bg-rose-100/80 hover:bg-rose-100",
    highlightBorder: "border-b-2 border-dashed border-rose-700",
    ring: "ring-rose-700/30",
    dot: "bg-rose-700",
    description:
      "Cited DOI/reference could not be found in CrossRef, OpenAlex, or arXiv.",
  },
  UNVERIFIABLE: {
    label: "Unverifiable (Abstained)",
    short: "Unverifiable",
    bg: "bg-slate-100",
    text: "text-slate-700",
    border: "border-slate-300",
    highlightBg: "bg-slate-200/70 hover:bg-slate-200",
    highlightBorder: "border-b-2 border-dotted border-slate-500",
    ring: "ring-slate-500/30",
    dot: "bg-slate-500",
    description:
      "Insufficient open abstract text or ambiguous match — Proofline abstains instead of guessing.",
  },
};

export function VerdictIcon({
  verdict,
  className = "h-3.5 w-3.5",
}: {
  verdict: Verdict;
  className?: string;
}) {
  switch (verdict) {
    case "VERIFIED":
      return <CheckCircle2 className={className} />;
    case "OVERCLAIMED":
      return <AlertTriangle className={className} />;
    case "CONTRADICTED":
      return <XCircle className={className} />;
    case "PHANTOM":
      return <FileQuestion className={className} />;
    case "UNVERIFIABLE":
      return <HelpCircle className={className} />;
  }
}

export default function VerdictBadge({
  verdict,
  compact = false,
}: {
  verdict: Verdict;
  compact?: boolean;
}) {
  const meta = VERDICT_META[verdict];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium tracking-tight ${meta.bg} ${meta.text} ${meta.border} ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      <VerdictIcon verdict={verdict} className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
      <span>{compact ? meta.short : meta.label}</span>
    </span>
  );
}
