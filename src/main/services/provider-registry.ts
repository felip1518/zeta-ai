import type { ProviderId } from "../types";

export type ModelOption = {
  id: string;
  label: string;
  free?: boolean;
  toolUseHint?: "bom" | "limitado" | "desconhecido";
};

export type ProviderMeta = {
  id: ProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  requiresApiKey: boolean;
  openAiCompatible: boolean;
  local: boolean;
  models: ModelOption[];
};

export const PROVIDER_REGISTRY: Record<ProviderId, ProviderMeta> = {
  anthropic: {
    id: "anthropic",
    label: "Anthropic (Claude)",
    defaultModel: "claude-sonnet-4-6",
    defaultBaseUrl: "https://api.anthropic.com",
    requiresApiKey: true,
    openAiCompatible: false,
    local: false,
    models: [
      { id: "claude-sonnet-4-6",           label: "Claude Sonnet 4.6",           toolUseHint: "bom" },
      { id: "claude-opus-4-7",             label: "Claude Opus 4.7",             toolUseHint: "bom" },
      { id: "claude-opus-4-6",             label: "Claude Opus 4.6",             toolUseHint: "bom" },
      { id: "claude-haiku-4-5-20251001",   label: "Claude Haiku 4.5",            toolUseHint: "bom" },
      { id: "claude-sonnet-4-5",           label: "Claude Sonnet 4.5",           toolUseHint: "bom" },
      { id: "claude-3-5-sonnet-20241022",  label: "Claude 3.5 Sonnet (legacy)",  toolUseHint: "bom" },
      { id: "claude-3-5-haiku-20241022",   label: "Claude 3.5 Haiku (legacy)",   toolUseHint: "bom" }
    ]
  },
  gemini: {
    id: "gemini",
    label: "Gemini",
    defaultModel: "gemini-3-flash-preview",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresApiKey: true,
    openAiCompatible: false,
    local: false,
    models: [
      { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview", toolUseHint: "bom" },
      { id: "gemini-2.5-pro",         label: "Gemini 2.5 Pro",         toolUseHint: "bom" },
      { id: "gemini-2.5-flash",       label: "Gemini 2.5 Flash",       toolUseHint: "bom" }
    ]
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "gpt-5.4",     label: "GPT-5.4",     toolUseHint: "bom" },
      { id: "gpt-5-mini",  label: "GPT-5 Mini",  toolUseHint: "bom" },
      { id: "gpt-4o",      label: "GPT-4o",      toolUseHint: "bom" },
      { id: "gpt-4o-mini", label: "GPT-4o Mini", toolUseHint: "bom" }
    ]
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    defaultModel: "deepseek-chat",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "deepseek-v4-pro",   label: "DeepSeek V4 Pro",   toolUseHint: "bom" },
      { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", toolUseHint: "bom" },
      { id: "deepseek-chat",     label: "DeepSeek Chat",     toolUseHint: "bom" },
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner", toolUseHint: "limitado" }
    ]
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    defaultModel: "openrouter/free",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "openrouter/free", label: "OpenRouter Free Router", free: true, toolUseHint: "desconhecido" },
      { id: "nvidia/nemotron-3-super-120b-a12b:free", label: "NVIDIA Nemotron 3 Super 120B A12B (free)", free: true, toolUseHint: "desconhecido" },
      { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B Instruct (free)", free: true, toolUseHint: "desconhecido" },
      { id: "google/gemini-2.0-flash-exp:free", label: "Gemini 2.0 Flash Exp (free)", free: true, toolUseHint: "desconhecido" },
      { id: "mistralai/mistral-7b-instruct:free", label: "Mistral 7B Instruct (free)", free: true, toolUseHint: "limitado" },
      { id: "openai/gpt-4o-mini", label: "OpenAI GPT-4o Mini", toolUseHint: "bom" },
      { id: "anthropic/claude-3.5-haiku", label: "Claude 3.5 Haiku", toolUseHint: "bom" }
    ]
  },
  ollama: {
    id: "ollama",
    label: "Ollama local",
    defaultModel: "qwen2.5-coder:7b",
    defaultBaseUrl: "http://localhost:11434/v1",
    requiresApiKey: false,
    openAiCompatible: true,
    local: true,
    models: [
      { id: "qwen2.5-coder:7b", label: "Qwen2.5 Coder 7B", toolUseHint: "bom" },
      { id: "qwen2.5-coder:14b", label: "Qwen2.5 Coder 14B", toolUseHint: "bom" },
      { id: "qwen3-coder:30b", label: "Qwen3 Coder 30B", toolUseHint: "bom" },
      { id: "deepseek-coder-v2:16b", label: "DeepSeek Coder V2 16B", toolUseHint: "bom" }
    ]
  },
  lmstudio: {
    id: "lmstudio",
    label: "LM Studio",
    defaultModel: "local-model",
    defaultBaseUrl: "http://localhost:1234/v1",
    requiresApiKey: false,
    openAiCompatible: true,
    local: true,
    models: [{ id: "local-model", label: "Modelo local carregado", toolUseHint: "desconhecido" }]
  },
  "github-models": {
    id: "github-models",
    label: "GitHub Models",
    defaultModel: "gpt-4o-mini",
    requiresApiKey: true,
    openAiCompatible: false,
    local: false,
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o Mini", toolUseHint: "bom" },
      { id: "gpt-4o", label: "GPT-4o", toolUseHint: "bom" }
    ]
  },
  codex: {
    id: "codex",
    label: "Codex",
    defaultModel: "codex",
    requiresApiKey: false,
    openAiCompatible: false,
    local: false,
    models: [{ id: "codex", label: "Configuração do Codex/OpenClaude", toolUseHint: "bom" }]
  },
  "custom-openai": {
    id: "custom-openai",
    label: "OpenAI compatível",
    defaultModel: "modelo-personalizado",
    defaultBaseUrl: "",
    requiresApiKey: false,
    openAiCompatible: true,
    local: false,
    models: [{ id: "modelo-personalizado", label: "Modelo personalizado", toolUseHint: "desconhecido" }]
  },
  xai: {
    id: "xai",
    label: "xAI (Grok)",
    defaultModel: "grok-4.3",
    defaultBaseUrl: "https://api.x.ai/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "grok-4.3", label: "Grok 4.3", toolUseHint: "bom" },
      { id: "grok-4",   label: "Grok 4",   toolUseHint: "bom" },
      { id: "grok-3",   label: "Grok 3",   toolUseHint: "bom" }
    ]
  },
  venice: {
    id: "venice",
    label: "Venice",
    defaultModel: "venice-uncensored",
    defaultBaseUrl: "https://api.venice.ai/api/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "venice-uncensored", label: "Venice Uncensored", toolUseHint: "desconhecido" }
    ]
  },
  "xiaomi-mimo": {
    id: "xiaomi-mimo",
    label: "Xiaomi MiMo",
    defaultModel: "mimo-v2.5-pro",
    defaultBaseUrl: "https://api.xiaomimimo.com/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "mimo-v2.5-pro",   label: "MiMo V2.5 Pro",   toolUseHint: "bom" },
      { id: "mimo-v2-pro",     label: "MiMo V2 Pro",     toolUseHint: "bom" },
      { id: "mimo-v2.5",       label: "MiMo V2.5",       toolUseHint: "bom" },
      { id: "mimo-v2-omni",    label: "MiMo V2 Omni",    toolUseHint: "bom" },
      { id: "mimo-v2-flash",   label: "MiMo V2 Flash",   toolUseHint: "bom" }
    ]
  },
  groq: {
    id: "groq",
    label: "Groq",
    defaultModel: "llama-3.3-70b-versatile",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    requiresApiKey: true,
    openAiCompatible: true,
    local: false,
    models: [
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile", toolUseHint: "bom" },
      { id: "llama-3.1-8b-instant",    label: "Llama 3.1 8B Instant",    toolUseHint: "desconhecido" },
      { id: "mixtral-8x7b-32768",      label: "Mixtral 8x7B",           toolUseHint: "bom" },
      { id: "gemma2-9b-it",           label: "Gemma 2 9B",             toolUseHint: "desconhecido" }
    ]
  }
};

export function getProviderMeta(provider: ProviderId) {
  return PROVIDER_REGISTRY[provider] || PROVIDER_REGISTRY.gemini;
}

export function getStaticModels(provider: ProviderId) {
  return getProviderMeta(provider).models;
}

export function getDefaultModel(provider: ProviderId) {
  return getProviderMeta(provider).defaultModel;
}

export function getDefaultBaseUrl(provider: ProviderId) {
  return getProviderMeta(provider).defaultBaseUrl || "";
}

export function getFallbackModel(provider: ProviderId, preferred?: ModelOption[]) {
  const dynamicFree = preferred?.find((model) => model.free)?.id;
  if (dynamicFree) return dynamicFree;
  return getProviderMeta(provider).models[0]?.id || getProviderMeta(provider).defaultModel;
}
