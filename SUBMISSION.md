# SLAY HACKS 2026 — Devpost Submission Kit

Copy and customize the fields below directly into your Devpost submission form. Verify all links and replace `<YOUR_LIVE_URL>`, `<YOUR_GITHUB_URL>`, and `<YOUR_VIDEO_URL>` before submitting.

---

## 1. Project Name & Tagline
- **Project Name:** Proofline
- **Tagline (Short Overview):** Live forensic workbench that catches hallucinated citations, retracted papers, numeric mismatches, and causal overclaims before you publish.

## 2. Problem & Solution
### Inspiration / Problem
Generative AI has made drafting literature reviews, essays, and policy briefs effortless — and silently broken citation integrity. Modern drafts routinely ship with:
1. **Phantom citations** (plausible-sounding DOIs and authors that do not exist),
2. **Citation drift & causal overclaiming** (citing a balanced or correlational study as if it "proves" or "always eliminates" a problem),
3. **Quantitative mismatches** (swapping `540-billion` parameters for `120-billion`, or misquoting `%` / `n=` / `p-values`), and
4. **Retracted sources** cited as settled science.

Students, researchers, peer reviewers, educators, and journalists spend hours manually checking DOIs and abstracts — or miss subtle errors entirely.

### What Proofline Does
Instead of asking an LLM to "guess" whether a paper sounds real from memory, **Proofline** runs a hybrid **deterministic + grounded-AI forensic pipeline** against live scholarly indexes:
- **Manuscript Claim Audit:** Paste text or upload `.pdf`, `.txt`, or `.md`. Proofline decomposes the draft into atomic checkable claims, verifies references live against **OpenAlex**, **CrossRef**, and **arXiv**, runs rule-based numeric/causal/retraction guardrails, performs abstract-grounded entailment, surfaces newer follow-up reviews, and proposes word-level redline rewrites you can accept or reject.
- **Zero-LLM BibTeX Reference Verifier:** Paste or upload a `.bib` file to verify every DOI, author, year, and retraction status directly against CrossRef, OpenAlex, and arXiv in seconds — no API key required — and export a cleaned `.bib` file.
- **Researcher & Educator Modes:** Switch between edit-focused revision workflows (with Markdown/JSON/Print audit logs) and an Educator triage view with an explicit anti-false-accusation notice.

## 3. AI Implementation (Models, APIs & Frameworks)
- **Framework:** Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Vitest.
- **Real-time Streaming:** `POST /api/audit` streams newline-delimited JSON (`application/x-ndjson`) events live across 4 stages (`extracting → retrieving → verifying → counter_evidence`).
- **Live Scholarly APIs (no keys required):**
  - **OpenAlex API** (DOI/search lookup, inverted-index abstract reconstruction, `is_retracted` flag, citation counts, follow-up review discovery),
  - **CrossRef REST API** (DOI resolution, bibliographic search, `update-to` / `is-retracted-by` retraction checks),
  - **arXiv Atom XML API** (preprint verification).
- **PDF Extraction:** Pure-JS `unpdf` endpoint (`POST /api/parse-pdf`) compatible with serverless deployment.
- **Pluggable LLM Layer (`src/lib/llm.ts`):**
  1. Ephemeral BYO API key entered in Settings (never stored server-side),
  2. Google Gemini API (`GEMINI_API_KEY`, default `gemini-2.5-flash`),
  3. Any OpenAI-compatible API (`LLM_API_KEY` — supports Adaption, OpenAI, Groq, OpenRouter),
  4. Local Ollama auto-detection (e.g., `gemma3:12b` / `gemma:2b`).
- **Deterministic Guardrails (`src/lib/deterministic.ts`):**
  - Citation-aware sentence splitter preserving `et al.`, decimals, and balanced parentheses inside Elsevier/Lancet DOIs (e.g., `10.1016/s0140-6736(97)11096-0`),
  - Bibliographic match scorer (DOI exact, author surname overlap, year delta, title Jaccard similarity),
  - Numeric discrepancy checker (`%`, `n=`, `p-values`, multipliers, hyphenated unit counts like `120-billion` vs `540-billion`),
  - Causal-language overreach detector,
  - Verbatim quote confirmation (discards quotes absent from the retrieved abstract),
  - Honest abstention override (`UNVERIFIABLE` when abstracts are missing/paywalled, excluded from the Integrity Score denominator and reported separately as Open-Index Coverage).
- **Word-Level Diff (`src/lib/diff.ts`):** Pure TypeScript LCS diff showing deleted exaggerations vs hedged rewrites.

## 4. Architecture Diagram
```mermaid
flowchart LR
  A["Draft (.pdf/.txt/.md) or .bib"] --> B["Claim / BibTeX Extractor"]
  B --> C["OpenAlex + CrossRef + arXiv"]
  C --> D["Deterministic Guardrails\n(DOI, Retraction, Numeric, Causal)"]
  D --> E["Grounded LLM Entailment\n(abstract text only)"]
  E --> F["Abstention & Quote Verifier"]
  F --> G["Split-Pane Forensic UI\n+ Word-Level Diff + Exports"]
```

## 5. Challenges, Responsible AI & Known Limitations
- **Challenges solved:** Handling real-world Elsevier/Lancet DOIs containing internal parentheses (`10.1016/s0140-6736(97)11096-0`), preventing sentence splitters from breaking inside `et al.` or decimals, reconstructing OpenAlex inverted-index abstracts accurately, and preventing slow local models from hitting concurrent timeouts.
- **Known limitations (disclosed in-app):**
  - Verifies open-access metadata and abstracts only — paywalled full PDFs, tables, and appendices are not read.
  - `PHANTOM` or `UNVERIFIABLE` flags can arise for books, brand-new preprints, or non-indexed venues and always require human check.
  - Automated flags are assistive triage signals and must **never** be used alone as proof of academic misconduct.
  - Drafts and user-supplied API keys are processed transiently in memory and never saved server-side.
  - Includes a clearly labeled **Illustrative Reference Snapshot** button built from verified OpenAlex/CrossRef records so visitors without an API key can inspect the UI (always distinguished from live AI runs).

## 6. Links & Verification
- **Working Demo:** `<YOUR_LIVE_URL>`
- **Source Code:** https://github.com/aiwithrajan/proofline
- **Demo Video (2–4 min):** `<YOUR_VIDEO_URL>`
- **Automated Tests:** 18 Vitest unit tests (`npm test`) covering citation extraction, balanced-paren DOIs, OpenAlex abstract reconstruction, numeric mismatches, causal overreach, retraction overrides, missing-abstract abstention, word-level diffs, BibTeX parsing/correction, rate limiting, and snapshot math consistency.
- **Built With:** Next.js, TypeScript, React, Tailwind CSS, OpenAlex API, CrossRef API, arXiv API, Zod, unpdf, Vitest, Gemini / OpenAI-compatible / Ollama.
