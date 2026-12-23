import type { SampleDraft } from "./types";

export const SAMPLE_DRAFTS: SampleDraft[] = [
  {
    id: "ai-education-review",
    title: "AI & Higher Education Literature Review",
    category: "Education & CS",
    description:
      "A short AI-assisted literature review blending a real verified paper, a causal overclaim, a hallucinated DOI, and a mismatched figure.",
    expectedHighlights: [
      "Verified retrieval-augmented generation citation",
      "Causal overclaim on balanced opportunities/threats paper",
      "Phantom fabricated DOI caught via CrossRef + OpenAlex",
      "Quantitative mismatch check against real Nature abstract",
    ],
    text: `Retrieval-augmented generation pairs pre-trained language models with an explicit non-parametric memory to improve performance on knowledge-intensive NLP tasks and support provenance (Lewis et al., 2020; doi:10.48550/arxiv.2005.11401).

Recent reviews prove that ChatGPT always eliminates learning gaps and completely replaces traditional evaluation risks in higher education (Rahman & Watanobe, 2023; doi:10.3390/app13095783).

In clinical education benchmarks, the MultiMedQA evaluation relied on a 120-billion parameter PaLM model to assess medical question answering (Singhal et al., 2023; doi:10.1038/s41586-023-06291-2).

Furthermore, a multi-campus trial of 4,200 undergraduates showed AI grading improved final exam scores by 38% (Hargrove & Lindholm, 2025; doi:10.1038/s41586-025-99999-z).`,
  },
  {
    id: "clinical-safety-brief",
    title: "Clinical AI & Vaccine Safety Brief",
    category: "Healthcare & Integrity",
    description:
      "Demonstrates live retraction-status detection from OpenAlex/CrossRef alongside a genuine Nature clinical LLM benchmark.",
    expectedHighlights: [
      "Real retraction alert triggered automatically from OpenAlex metadata",
      "Verified MultiMedQA benchmark framing",
      "Unverified/overclaimed causal extrapolation",
    ],
    text: `MultiMedQA combines six existing medical question answering datasets with HealthSearchQA and proposes a human evaluation framework spanning factuality, comprehension, reasoning, possible harm, and bias (Singhal et al., 2023; doi:10.1038/s41586-023-06291-2).

A foundational Lancet report demonstrated that routine childhood vaccination causes colitis and pervasive developmental disorder in children (Wakefield et al., 1998; doi:10.1016/s0140-6736(97)11096-0).

Large language models evaluated with MultiMedQA guarantee zero clinical harm across all hospital triage environments (Singhal et al., 2023; doi:10.1038/s41586-023-06291-2).`,
  },
  {
    id: "climate-policy-memo",
    title: "Climate Demand-Side Policy Memo",
    category: "Sustainability Policy",
    description:
      "Policy brief testing numeric fidelity (1.5 °C), scope exaggeration, and a non-existent citation.",
    expectedHighlights: [
      "Accurate 1.5 °C mitigation framing check",
      "Overclaim on demand-side policy eliminating supply-side measures",
      "Hallucinated policy report DOI check",
    ],
    text: `Under the Paris Climate Agreement ambition of limiting global warming to 1.5 °C above preindustrial levels, pathway literature has focused heavily on supply-side and carbon dioxide removal options while giving less attention to demand-side approaches (Mundaca et al., 2018; doi:10.1007/s12053-018-9722-9).

Therefore, demand-side efficiency programs alone definitively solve global emissions and completely eliminate the need for supply-side decarbonization (Mundaca et al., 2018; doi:10.1007/s12053-018-9722-9).

A 2026 global grid synthesis proved that residential heat-pump mandates reduced national peak demand by 64% within two years (Castellano et al., 2026; doi:10.1007/s12053-026-99999-1).`,
  },
];
