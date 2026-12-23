import { NextResponse } from "next/server";
import { resolveActiveProvider, stripProviderSecrets } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const resolved = await resolveActiveProvider();
  return NextResponse.json({
    ok: true,
    service: "proofline",
    provider: stripProviderSecrets(resolved),
    scholarlyApis: ["openalex", "crossref", "arxiv"],
  });
}
