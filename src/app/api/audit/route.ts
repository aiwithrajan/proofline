import { z } from "zod";
import { runAuditPipeline } from "@/lib/pipeline";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import type { LLMRuntimeConfig, StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RequestSchema = z.object({
  draftText: z.string().trim().min(20, "Paste at least 20 characters to audit.").max(12000, "Draft exceeds 12,000 character MVP limit."),
  draftTitle: z.string().max(180).optional(),
  llmConfig: z
    .object({
      provider: z.enum(["gemini", "openai-compatible", "ollama"]).optional(),
      apiKey: z.string().max(400).optional(),
      baseUrl: z.string().max(400).optional(),
      model: z.string().max(160).optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ error: "Invalid JSON request body." }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: parsed.error.issues[0]?.message ?? "Invalid audit request.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const { draftText, draftTitle, llmConfig } = parsed.data;

  // Apply gentle rate limiting only when using the server's hosted API key (never throttle BYO keys)
  const usingByo = Boolean(llmConfig?.apiKey?.trim() || llmConfig?.provider === "ollama");
  if (!usingByo) {
    const rl = checkRateLimit(getClientIp(request), 15, 10 * 60 * 1000);
    if (!rl.allowed) {
      return new Response(
        JSON.stringify({
          error: `Rate limit reached for hosted demo key. Try again in ${rl.retryAfterSeconds}s or add your own API key in Settings.`,
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(rl.retryAfterSeconds),
          },
        },
      );
    }
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // Client disconnected
        }
      };

      try {
        await runAuditPipeline({
          draftText,
          draftTitle,
          llmConfig: llmConfig as LLMRuntimeConfig | undefined,
          emit,
        });
      } catch (err) {
        emit({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Unexpected pipeline error during verification.",
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
