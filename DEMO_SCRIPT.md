# Proofline — 2:45 Demo Video Script

Target length: **2 min 45 sec** (fits the recommended 2–4 min window). Record at 1080p, 16:9 browser window zoomed slightly to `110%` so text reads crisply.

---

### [0:00 – 0:20] The Hook — Why This Matters
- **Visual:** Start on **Proofline** already open on the **BibTeX Reference Verifier** tab (so zero waiting!).
- **Voiceover:** "AI makes writing a literature review take 30 seconds — and silently sneaks in fabricated DOIs, wrong years, and even *retracted* papers. Proofline doesn't ask another LLM to guess if a citation sounds real. It checks every claim live against OpenAlex, CrossRef, and arXiv."

### [0:20 – 0:50] Live Zero-LLM BibTeX Audit (Instant Proof!)
- **Action:** Click **Verify Bibliography Live** on the pre-loaded 4-entry `.bib` sample.
- **Visual:** Point cursor to all 4 cards as results appear:
  - `lewis2020rag` → **Verified**
  - `singhal2023wrongyear` → **Metadata Mismatch** (2021 vs 2023, auto-corrected `.bib` diff box!)
  - `wakefield1998retracted` → **Retracted** (flagged live from OpenAlex!)
  - `hargrove2025phantom` → **Phantom / Not Found**
- **Action:** Hover **Download Clean .bib**.
- **Voiceover:** "Zero API key required — in a few seconds it caught a year mismatch, a real 1998 retracted Lancet paper, and a fabricated DOI, and generated a clean `.bib` export."

### [0:50 – 1:45] Live Manuscript Claim Audit & Word-Level Redline Diff
- **Action:** Switch to **Manuscript Claim Audit** tab, click **Run Forensic Audit** (with a fast Gemini / Groq / OpenAI key connected so it streams live in seconds!).
- **Visual:** Watch the 4-stage pipeline stepper animate (`Decompose → CrossRef/OpenAlex/arXiv → Guardrails & Entailment → Counter-Evidence`) and underline highlights appear in the manuscript.
- **Action:** Click Claim 2 (`OVERCLAIMED`: Rahman & Watanobe 2023): show the **Evidence Trace strip**, **Verbatim Quote**, **Causal Overreach** badge, and **Word-Level Redline Diff** (red strikethrough on *proves / always eliminates* → green hedged rewrite!). Click **Accept Rewrite**.
- **Action:** Click Claim 3 (`120-billion` vs `540-billion` Nature mismatch) and Claim 4 (`PHANTOM` DOI).
- **Voiceover:** "Every verdict is strictly grounded in the retrieved abstract, with deterministic guardrails checking exact numbers, causal phrasing, and verbatim quotes."

### [1:45 – 2:15] Responsible AI & Educator Mode
- **Action:** Toggle header to **Educator**. Show the **Human Review Required** anti-false-accusation notice and automatic filter to `Needs Human Review`.
- **Action:** Open **Methodology** modal briefly — scroll past scoring formula (`UNVERIFIABLE` excluded from denominator, tracked as Coverage %), privacy pledge, and known limitations.
- **Voiceover:** "When an abstract is paywalled, Proofline refuses to bluff — it abstains as `UNVERIFIABLE`. And in Educator mode, it explicitly warns against treating automated flags alone as proof of misconduct."

### [2:15 – 2:45] Exports, PDF Upload & Close
- **Action:** Point to **Upload .pdf / .txt / .md**, click **Report .md** (or **Copy Revised**), and show the clean proportional verdict bar.
- **Voiceover:** "Researchers can upload PDFs directly, accept hedged rewrites, and export a transparent Markdown or JSON audit trail. Proofline — verify every claim before you publish."
