export interface DiffToken {
  type: "equal" | "added" | "removed";
  value: string;
}

/**
 * Word-level LCS diff between original claim text and suggested faithful rewrite.
 * Preserves whitespace cleanly for crisp editorial redline rendering.
 */
export function computeWordDiff(original: string, revised: string): DiffToken[] {
  const splitTokens = (s: string) => s.match(/\S+|\s+/g) ?? [];
  const a = splitTokens(original);
  const b = splitTokens(revised);

  const m = a.length;
  const n = b.length;

  // Guard huge inputs against O(m*n) memory spikes
  if (m * n > 250000) {
    return [
      { type: "removed", value: original },
      { type: "added", value: revised },
    ];
  }

  const dp: Uint16Array[] = Array.from(
    { length: m + 1 },
    () => new Uint16Array(n + 1),
  );

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = Math.max(nextRow[j], row[j + 1]);
      }
    }
  }

  const raw: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: "equal", value: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: "removed", value: a[i] });
      i += 1;
    } else {
      raw.push({ type: "added", value: b[j] });
      j += 1;
    }
  }
  while (i < m) raw.push({ type: "removed", value: a[i++] });
  while (j < n) raw.push({ type: "added", value: b[j++] });

  // Coalesce adjacent tokens of the same type
  const merged: DiffToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.value += tok.value;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}
