# Proofline

**Verify every claim and catch hallucinated citations before you publish.**

**[🚀 Live Demo](https://proofline-sandy.vercel.app)** · **[▶ Watch the 1:08 Demo Video](https://youtu.be/RhmmYfynCM0)** · **[GitHub Repo](https://github.com/aiwithrajan/proofline)**

Proofline is an AI-assisted forensic verification workbench built for **SLAY HACKS 2026**. Paste a literature review, student essay, policy memo, or AI-generated draft and Proofline decomposes it into atomic claims, verifies every reference live against **OpenAlex**, **CrossRef**, and **arXiv**, applies deterministic anti-hallucination guardrails, and streams a side-by-side audit report with human-in-the-loop rewrites.

## Why It Stands Out

- **Not another chatbot or summarizer:** Evaluates prose *forensically* against real primary metadata — never asking an LLM to "guess" from memory whether a citation is real.
- **Two Integrated Workbenches:**
  1. **Manuscript Claim Audit** (`.pdf`, `.txt`, `.md`, or paste): AI claim extraction + live scholarly retrieval + grounded entailment + word-level redline rewrites + counter-evidence discovery.
  2. **BibTeX Reference Verifier** (`.bib` upload or paste, **Zero-LLM required**): deterministically verifies DOIs, authors, years, and retraction status across OpenAlex, CrossRef, and arXiv, then exports a cleaned `.bib` file.
- **5 Forensic Verdicts + Honest Abstention:** `VERIFIED`, `OVERCLAIMED`, `CONTRADICTED`, `PHANTOM`, and `UNVERIFIABLE` (explicitly abstains when an abstract is paywalled or ambiguous).
- **Live Retraction Detection:** Flags formally retracted papers straight from OpenAlex (`is_retracted`) and CrossRef (`update-to` / `is-retracted-by`) metadata.
- **Deterministic Guardrails:** Balanced-paren DOI parsing (e.g., Lancet `10.1016/s0140-6736(97)11096-0`), bibliographic match scoring, numeric discrepancy checks (`%`, `n=`, `p-values`, multipliers, hyphenated unit counts like `120-billion` vs `540-billion`), causal-overreach detection, and verbatim quote confirmation.
- **Visual Forensic UX:** Stacked proportional verdict bar, interactive Evidence Trace strip, word-level LCS redline diff on suggested rewrites, Researcher & Educator modes (with anti-false-accusation notice), and Markdown/JSON/Print PDF exports.
- **Safe Hosted Demos:** Sliding-window rate limiting on hosted server keys (`src/lib/rateLimit.ts`) plus a clearly labeled **Illustrative Reference Snapshot** preview for visitors without an API key.

## Screenshots

| Live Zero-LLM BibTeX Verifier | Manuscript Forensic Split-Pane |
| --- | --- |
| ![Live BibTeX Verifier](demo-assets/02-bibtex-live.png) | ![Annotated Manuscript and Evidence Trace](demo-assets/03b-redline-diff.png) |

| Educator Anti-False-Accusation Mode | Methodology & Responsible AI |
| --- | --- |
| ![Educator Mode](demo-assets/04-educator-mode.png) | ![Methodology Modal](demo-assets/05-methodology.png) |

## Architecture

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Lucide icons.
- **Streaming API:** `POST /api/audit` streams newline-delimited JSON (`application/x-ndjson`) events live as claims progress through extraction, retrieval, verification, and counter-evidence discovery.
- **Scholarly Indexes (Free, No Keys Required):** OpenAlex, CrossRef, and arXiv Atom API with caching, timeouts, and OpenAlex inverted-index abstract reconstruction.
- **Pluggable Real LLM Layer (`src/lib/llm.ts`):**
  1. Ephemeral user-supplied BYO key in Settings (never stored server-side)
  2. `GEMINI_API_KEY` (default `gemini-2.5-flash`)
  3. `LLM_API_KEY` + `LLM_BASE_URL` + `LLM_MODEL` (any OpenAI-compatible endpoint such as Adaption, OpenAI, Groq, or OpenRouter)
  4. Local Ollama auto-detection (default `http://127.0.0.1:11434`, e.g., `gemma3:12b`)

## Quick Start

```bash
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY or LLM_API_KEY, or run Ollama locally
npm run dev
```

Open `http://localhost:3000`. Click any sample draft (such as **AI & Higher Education Literature Review** or **Clinical AI & Vaccine Safety Brief**) and press **Run Forensic Audit**.

## Scripts

```bash
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit tests (deterministic engine, guardrails, arXiv parser)
npm run build       # Production Next.js build
```

## Responsible AI & Known Limitations

- Verifies open-access metadata and abstracts only (paywalled full PDFs, tables, and appendices are not read).
- Honest abstention: missing abstracts or ambiguous matches are overridden to `UNVERIFIABLE` and excluded from the Integrity Score denominator (reported separately as Open-Index Coverage).
- Drafts are processed transiently in memory; no drafts or API keys are persisted on the server.
- Automated flags are assistive triage signals and must never be used alone as evidence of academic misconduct.
