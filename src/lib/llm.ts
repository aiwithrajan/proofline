import type { z } from "zod";
import type { ActiveProviderInfo, LLMRuntimeConfig } from "./types";

const LLM_TIMEOUT_MS = 45000;

interface ResolvedProvider extends ActiveProviderInfo {
  apiKey?: string;
  baseUrl?: string;
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Resolves the active real LLM provider without exposing secrets.
 * Priority: BYO request config -> GEMINI_API_KEY -> LLM_API_KEY -> local Ollama.
 */
export async function resolveActiveProvider(
  byo?: LLMRuntimeConfig,
): Promise<ResolvedProvider> {
  // 1. User-supplied ephemeral BYO key (never persisted server-side)
  if (byo?.provider && (byo.provider === "ollama" || byo.apiKey?.trim())) {
    if (byo.provider === "gemini") {
      const model = byo.model?.trim() || "gemini-2.5-flash";
      return {
        available: true,
        provider: "gemini",
        model,
        source: "byo",
        endpointLabel: "Google Gemini API (BYO key, ephemeral)",
        apiKey: byo.apiKey!.trim(),
      };
    }
    if (byo.provider === "openai-compatible") {
      const baseUrl = normalizeBaseUrl(
        byo.baseUrl?.trim() || "https://api.openai.com/v1",
      );
      const model = byo.model?.trim() || "gpt-4o-mini";
      return {
        available: true,
        provider: "openai-compatible",
        model,
        source: "byo",
        endpointLabel: `${new URL(baseUrl).host} (BYO key, ephemeral)`,
        baseUrl,
        apiKey: byo.apiKey!.trim(),
      };
    }
    if (byo.provider === "ollama") {
      const baseUrl = normalizeBaseUrl(
        byo.baseUrl?.trim() || "http://127.0.0.1:11434",
      );
      const model = byo.model?.trim() || "gemma3:12b";
      return {
        available: true,
        provider: "ollama",
        model,
        source: "byo",
        endpointLabel: `${baseUrl} (local Ollama)`,
        baseUrl,
      };
    }
  }

  // 2. Server env: Gemini API
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    return {
      available: true,
      provider: "gemini",
      model,
      source: "env",
      endpointLabel: "Google Gemini API",
      apiKey: geminiKey,
    };
  }

  // 3. Server env: OpenAI-compatible (Adaption, OpenAI, Groq, OpenRouter)
  const openaiKey = process.env.LLM_API_KEY?.trim();
  if (openaiKey) {
    const baseUrl = normalizeBaseUrl(
      process.env.LLM_BASE_URL?.trim() || "https://api.openai.com/v1",
    );
    const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";
    let host = "openai-compatible";
    try {
      host = new URL(baseUrl).host;
    } catch {
      // keep fallback label
    }
    return {
      available: true,
      provider: "openai-compatible",
      model,
      source: "env",
      endpointLabel: `${host} (OpenAI-compatible)`,
      baseUrl,
      apiKey: openaiKey,
    };
  }

  // 4. Local Ollama auto-detection (safe 1.5s probe)
  const ollamaBase = normalizeBaseUrl(
    process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434",
  );
  const preferredModel = process.env.OLLAMA_MODEL?.trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${ollamaBase}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        models?: Array<{ name: string }>;
      };
      const names = (data.models ?? []).map((m) => m.name);
      const chosen =
        (preferredModel && names.includes(preferredModel) && preferredModel) ||
        names.find((n) => n.startsWith("gemma3:12b")) ||
        names.find((n) => n.startsWith("gemma3")) ||
        names.find((n) => !n.includes("embed")) ||
        names[0];
      if (chosen) {
        return {
          available: true,
          provider: "ollama",
          model: chosen,
          source: "ollama-auto",
          endpointLabel: "Local Ollama",
          baseUrl: ollamaBase,
        };
      }
    }
  } catch {
    // Ollama not reachable (normal on cloud deployments without env keys)
  }

  return {
    available: false,
    provider: "none",
    model: "none",
    source: "none",
    endpointLabel: "No LLM configured",
    note: "Add a Gemini or OpenAI-compatible API key in Settings (ephemeral, never stored) or configure GEMINI_API_KEY / LLM_API_KEY / Ollama on the server.",
  };
}

export function stripProviderSecrets(p: ResolvedProvider): ActiveProviderInfo {
  return {
    available: p.available,
    provider: p.provider,
    model: p.model,
    source: p.source,
    endpointLabel: p.endpointLabel,
    note: p.note,
  };
}

/**
 * Extracts a JSON object from raw LLM output even if wrapped in markdown fences.
 */
export function parseJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("LLM did not return valid JSON.");
  }
}

export async function generateStructuredJson<T>(params: {
  provider: ResolvedProvider;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
}): Promise<T> {
  const { provider, systemPrompt, userPrompt, schema } = params;
  if (!provider.available || provider.provider === "none") {
    throw new Error(
      provider.note ?? "No LLM provider configured. Open Settings to connect one.",
    );
  }

  const timeoutMs = provider.provider === "ollama" ? 180000 : LLM_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let rawText = "";

  try {
    if (provider.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        provider.model,
      )}:generateContent?key=${encodeURIComponent(provider.apiKey ?? "")}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Gemini API error (${res.status}): ${errBody.slice(0, 220)}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } else if (provider.provider === "openai-compatible") {
      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey ?? ""}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`LLM API error (${res.status}): ${errBody.slice(0, 220)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawText = data.choices?.[0]?.message?.content ?? "";
    } else if (provider.provider === "ollama") {
      const res = await fetch(`${provider.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          stream: false,
          format: "json",
          options: { temperature: 0.1, num_predict: 320, num_ctx: 2048 },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Ollama error (${res.status}): ${errBody.slice(0, 220)}`);
      }
      const data = (await res.json()) as { message?: { content?: string } };
      rawText = data.message?.content ?? "";
    }
  } finally {
    clearTimeout(timer);
  }

  const parsed = parseJsonObject(rawText);
  return schema.parse(parsed);
}
