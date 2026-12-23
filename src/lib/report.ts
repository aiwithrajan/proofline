import type { AuditResult } from "./types";

export function buildMarkdownReport(audit: AuditResult): string {
  const { summary, claims } = audit;
  const lines: string[] = [];

  lines.push(`# Proofline Verification Report`);
  if (audit.draftTitle) lines.push(`**Draft:** ${audit.draftTitle}`);
  lines.push(`**Generated:** ${new Date(summary.completedAt).toISOString()}`);
  lines.push(
    `**Model:** ${summary.providerUsed.provider} / \`${summary.providerUsed.model}\` (${summary.providerUsed.endpointLabel})`,
  );
  lines.push(`**Scholarly Indexes Queried:** ${summary.apisUsed.join(", ") || "none"}`);
  lines.push(`**Run Duration:** ${(summary.durationMs / 1000).toFixed(1)}s`);
  lines.push("");

  lines.push("## Integrity Summary");
  lines.push("");
  lines.push(
    `- **Integrity Score (evaluable claims):** ${summary.integrityScore === null ? "N/A" : `${summary.integrityScore} / 100`}`,
  );
  lines.push(`- **Verification Coverage:** ${summary.verificationCoverage}%`);
  lines.push(`- **Total Claims:** ${summary.totalClaims}`);
  lines.push(
    `- **Breakdown:** Verified ${summary.counts.VERIFIED} | Overclaimed ${summary.counts.OVERCLAIMED} | Contradicted ${summary.counts.CONTRADICTED} | Phantom ${summary.counts.PHANTOM} | Unverifiable ${summary.counts.UNVERIFIABLE}`,
  );
  if (summary.retractedCount > 0) {
    lines.push(`- **Retraction Alerts:** ${summary.retractedCount}`);
  }
  lines.push("");

  lines.push("## Claim-by-Claim Forensic Audit");
  lines.push("");

  claims.forEach((c, idx) => {
    lines.push(`### ${idx + 1}. [${c.verdict}] (${c.confidence} confidence)`);
    lines.push(`> ${c.rawText}`);
    lines.push("");
    lines.push(`- **Rationale:** ${c.rationale}`);
    if (c.evidenceSource) {
      lines.push(
        `- **Matched Source:** ${c.evidenceSource.title} (${c.evidenceSource.authors.slice(0, 3).join(", ")}, ${c.evidenceSource.year ?? "n.d."}) — ${c.evidenceSource.doi ? `https://doi.org/${c.evidenceSource.doi}` : c.evidenceSource.url ?? c.evidenceSource.sourceApi}`,
      );
      lines.push(
        `- **Bibliographic Match Score:** ${Math.round(c.evidenceSource.match.compositeScore * 100)}% (DOI exact: ${c.evidenceSource.match.doiExact ? "yes" : "no"}, Title overlap: ${Math.round(c.evidenceSource.match.titleSimilarity * 100)}%)`,
      );
    }
    if (c.retractionAlert) {
      lines.push(`- **RETRACTION ALERT:** ${c.retractionAlert}`);
    }
    if (c.verbatimQuote) {
      lines.push(`- **Verbatim Abstract Excerpt:** "${c.verbatimQuote}"`);
    }
    if (c.guardrailApplied) {
      lines.push(`- **Deterministic Guardrail:** ${c.guardrailApplied}`);
    }
    if (c.numericChecks.length > 0) {
      lines.push(
        `- **Numeric Checks:** ${c.numericChecks.map((n) => `${n.token} (${n.status})`).join("; ")}`,
      );
    }
    if (c.causalFlag.flagged) {
      lines.push(`- **Causal Overreach Flag:** ${c.causalFlag.note}`);
    }
    if (c.suggestedRewrite) {
      lines.push(`- **Suggested Rewrite (${c.editState}):** ${c.suggestedRewrite}`);
    }
    lines.push("");
  });

  lines.push("## Responsible AI Disclosure & Limitations");
  lines.push("");
  summary.limitations.forEach((l) => lines.push(`- ${l}`));
  lines.push("");
  lines.push(
    "_Generated with Proofline — assistive citation & claim verification. Draft text was processed transiently and not stored on the server._",
  );

  return lines.join("\n");
}

export function applyAcceptedRewrites(
  draftText: string,
  claims: AuditResult["claims"],
): string {
  const accepted = claims
    .filter(
      (c) =>
        c.editState === "accepted" &&
        c.suggestedRewrite &&
        c.startIndex >= 0 &&
        c.endIndex > c.startIndex,
    )
    .sort((a, b) => b.startIndex - a.startIndex);

  let updated = draftText;
  for (const c of accepted) {
    updated =
      updated.slice(0, c.startIndex) +
      c.suggestedRewrite! +
      updated.slice(c.endIndex);
  }
  return updated;
}
