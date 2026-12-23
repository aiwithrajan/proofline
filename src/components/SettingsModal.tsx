"use client";

import { KeyRound, Server, X } from "lucide-react";
import { useState } from "react";
import type { ActiveProviderInfo, LLMProviderKind, LLMRuntimeConfig } from "@/lib/types";

export default function SettingsModal({
  open,
  onClose,
  serverProvider,
  config,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  serverProvider: ActiveProviderInfo | null;
  config: LLMRuntimeConfig;
  onSave: (next: LLMRuntimeConfig) => void;
}) {
  const [provider, setProvider] = useState<"" | LLMProviderKind>(
    config.provider ?? "",
  );
  const [apiKey, setApiKey] = useState(config.apiKey ?? "");
  const [baseUrl, setBaseUrl] = useState(config.baseUrl ?? "");
  const [model, setModel] = useState(config.model ?? "");

  if (!open) return null;

  const handleSave = () => {
    if (!provider) {
      onSave({});
    } else {
      onSave({
        provider,
        apiKey: apiKey.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
      });
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#e4e0d5] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#efece4] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1d3557]/10 text-[#1d3557]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-editorial text-lg font-semibold text-[#16181d]">
                LLM Provider Settings
              </h2>
              <p className="text-xs text-[#525763]">
                Keys stay in memory only and are never saved on the server
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#525763] hover:bg-[#f1eee7]"
            aria-label="Close settings modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#e4e0d5] bg-[#faf9f6] px-3 py-2.5 text-xs text-[#525763]">
          <Server className="h-3.5 w-3.5 shrink-0 text-[#1d3557]" />
          <span>
            Server default:{" "}
            <strong className="text-[#16181d]">
              {serverProvider?.available
                ? `${serverProvider.provider} · ${serverProvider.model} (${serverProvider.endpointLabel})`
                : "None detected — choose a BYO provider below"}
            </strong>
          </span>
        </div>

        <div className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#525763]">
              Provider Override
            </label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as "" | LLMProviderKind)}
              className="w-full rounded-lg border border-[#d8d3c8] bg-white px-3 py-2 text-sm focus:border-[#1d3557] focus:outline-none"
            >
              <option value="">Use server default (auto-detect)</option>
              <option value="gemini">Google Gemini API (free tier supported)</option>
              <option value="openai-compatible">
                OpenAI-compatible (Adaption, OpenAI, Groq, OpenRouter)
              </option>
              <option value="ollama">Local Ollama</option>
            </select>
          </div>

          {provider && provider !== "ollama" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525763]">
                API Key (ephemeral)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  provider === "gemini" ? "AIza…" : "sk-…"
                }
                className="w-full rounded-lg border border-[#d8d3c8] bg-white px-3 py-2 font-mono-tech text-xs focus:border-[#1d3557] focus:outline-none"
              />
            </div>
          )}

          {(provider === "openai-compatible" || provider === "ollama") && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525763]">
                Base URL
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={
                  provider === "ollama"
                    ? "http://127.0.0.1:11434"
                    : "https://api.openai.com/v1"
                }
                className="w-full rounded-lg border border-[#d8d3c8] bg-white px-3 py-2 font-mono-tech text-xs focus:border-[#1d3557] focus:outline-none"
              />
            </div>
          )}

          {provider && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525763]">
                Model ID
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={
                  provider === "gemini"
                    ? "gemini-2.5-flash"
                    : provider === "ollama"
                      ? "gemma3:12b"
                      : "gpt-4o-mini"
                }
                className="w-full rounded-lg border border-[#d8d3c8] bg-white px-3 py-2 font-mono-tech text-xs focus:border-[#1d3557] focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-[#d8d3c8] px-3.5 py-1.5 text-xs font-medium text-[#525763] hover:bg-[#f1eee7]"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="rounded-lg bg-[#1d3557] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#152842]"
          >
            Apply Settings
          </button>
        </div>
      </div>
    </div>
  );
}
