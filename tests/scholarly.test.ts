import { describe, expect, it } from "vitest";
import { parseJsonObject } from "@/lib/llm";
import { parseArxivAtom } from "@/lib/scholarly";

describe("scholarly parsing & LLM JSON utilities", () => {
  it("parses arXiv Atom XML entries accurately", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2005.11401v4</id>
    <published>2020-05-22T17:58:00Z</published>
    <title>Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks</title>
    <summary>Large pre-trained language models store factual knowledge in their parameters.</summary>
    <author><name>Patrick Lewis</name></author>
    <author><name>Ethan Perez</name></author>
    <arxiv:doi>10.48550/arxiv.2005.11401</arxiv:doi>
  </entry>
</feed>`;
    const parsed = parseArxivAtom(
      xml,
      { raw: "(Lewis et al., 2020)", authors: ["Lewis"], year: 2020 },
      "Retrieval-Augmented Generation",
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].year).toBe(2020);
    expect(parsed[0].authors).toEqual(["Patrick Lewis", "Ethan Perez"]);
    expect(parsed[0].doi).toBe("10.48550/arxiv.2005.11401");
    expect(parsed[0].match.compositeScore).toBeGreaterThan(0.6);
  });

  it("extracts JSON from markdown-fenced or chatty LLM responses", () => {
    const fenced = 'Here is the result:\n```json\n{"verdict":"OVERCLAIMED","confidence":"high"}\n```';
    expect(parseJsonObject(fenced)).toEqual({
      verdict: "OVERCLAIMED",
      confidence: "high",
    });
  });
});
