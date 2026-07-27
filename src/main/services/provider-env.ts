import fs from "node:fs";
import path from "node:path";
import type { AppSettings } from "../types";
import { maskSensitiveText } from "./security-utils";

function truthy(value?: string) {
  return typeof value === "string" && value.trim().length > 0;
}

function clean(value?: string) {
  return String(value || "").trim();
}

function escapeEnv(value?: string) {
  const raw = clean(value);
  if (!raw) return "";
  if (/^[A-Za-z0-9_./:@-]+$/.test(raw)) return raw;
  return JSON.stringify(raw);
}

function secretValues(settings: AppSettings) {
  return [
    settings.apiKey,
    settings.firecrawlApiKey,
    ...Object.values(settings.providerApiKeys || {})
  ].filter(Boolean) as string[];
}

const PROVIDER_ENV_KEYS = [
  "CLAUDE_CODE_USE_OPENAI",
  "CLAUDE_CODE_USE_GITHUB",
  "CLAUDE_CODE_USE_GEMINI",
  "CLAUDE_CODE_USE_MISTRAL",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_PROVIDER_PROFILE_ENV_APPLIED",
  "CLAUDE_CODE_PROVIDER_PROFILE_ENV_APPLIED_ID",
  "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_API_BASE",
  "OPENAI_MODEL",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_MODEL",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_BASE_URL",
  "GEMINI_AUTH_MODE",
  "GEMINI_ACCESS_TOKEN",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "GITHUB_MODELS_TOKEN",
  "GITHUB_MODEL",
  "CODEX_API_KEY",
  "CODEX_CREDENTIAL_SOURCE",
  "CHATGPT_ACCOUNT_ID",
  "CODEX_ACCOUNT_ID",
  "MISTRAL_API_KEY",
  "MISTRAL_BASE_URL",
  "MISTRAL_MODEL",
  "NVIDIA_NIM",
  "NVIDIA_API_KEY",
  "NVIDIA_MODEL",
  "MINIMAX_API_KEY",
  "MINIMAX_BASE_URL",
  "MINIMAX_MODEL",
  "MAX_THINKING_TOKENS",
  "CLAUDE_CODE_DISABLE_THINKING"
];

function clearProviderEnv(env: NodeJS.ProcessEnv) {
  for (const key of PROVIDER_ENV_KEYS) delete env[key];
}

// ── Tipo compartilhado de input de runtime ───────────────────────────

export type RuntimeEnvInput = {
  provider: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  thinkingLevel?: string;
};

// ── Logica de provider centralizada ─────────────────────────────────
// buildOpenClaudeEnv e buildRuntimeEnv chamam esta funcao.
// Para adicionar/alterar um provider, edite apenas aqui.

function applyProviderEnv(env: NodeJS.ProcessEnv, input: RuntimeEnvInput): void {
  const provider = clean(input.provider);
  const model    = clean(input.model   || "");
  const apiKey   = clean(input.apiKey  || "");
  const baseUrl  = clean(input.baseUrl || "");

  // NVIDIA NIM: detectado pela base URL antes de qualquer provider especifico
  if (baseUrl && /nvidia/i.test(baseUrl)) {
    env.NVIDIA_NIM = "1";
    if (apiKey) env.NVIDIA_API_KEY = apiKey;
  }

  if (provider === "anthropic") {
    if (apiKey)  env.ANTHROPIC_API_KEY  = apiKey;
    if (baseUrl) env.ANTHROPIC_BASE_URL = baseUrl;
    if (model)   env.ANTHROPIC_MODEL    = model;
    // Desabilita cache_control.scope:global (bug no OpenClaude v0.8.0 com tools)
    // A API Anthropic exige que todos os blocos anteriores a scope:global
    // tambem tenham scope:global, mas tools renderizam antes do system prompt.
    // Org-level caching ainda funciona e nao causa 400.
    env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS = "1";
  }

  if (provider === "gemini") {
    env.CLAUDE_CODE_USE_GEMINI = "1";
    if (apiKey) {
      env.GEMINI_API_KEY  = apiKey;
      env.GOOGLE_API_KEY  = apiKey;
    }
    if (baseUrl) env.GEMINI_BASE_URL = baseUrl;
    if (model) {
      env.GEMINI_MODEL     = model;
      env.ANTHROPIC_MODEL  = model;
    }
  }

  if (provider === "openai") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey)  env.OPENAI_API_KEY = apiKey;
    if (model) {
      env.OPENAI_MODEL    = model;
      env.ANTHROPIC_MODEL = model;
    }
    if (baseUrl) env.OPENAI_BASE_URL = baseUrl;
  }

  if (provider === "deepseek") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL  = baseUrl || "https://api.deepseek.com/v1";
    env.OPENAI_MODEL     = model   || "deepseek-chat";
    env.ANTHROPIC_MODEL  = env.OPENAI_MODEL;
  }

  if (provider === "openrouter") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL          = baseUrl || "https://openrouter.ai/api/v1";
    env.OPENAI_MODEL             = model   || "openrouter/free";
    env.ANTHROPIC_MODEL          = env.OPENAI_MODEL;
    env.OPENROUTER_SITE_URL      = "http://localhost";
    env.OPENROUTER_APP_NAME      = "Zeta AI Desktop";
  }

  if (provider === "ollama") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    env.OPENAI_API_KEY  = apiKey || "ollama";
    env.OPENAI_BASE_URL = baseUrl || "http://localhost:11434/v1";
    env.OPENAI_MODEL    = model   || "qwen2.5-coder:7b";
    env.ANTHROPIC_MODEL = env.OPENAI_MODEL;
  }

  if (provider === "lmstudio") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    env.OPENAI_API_KEY  = apiKey || "lm-studio";
    env.OPENAI_BASE_URL = baseUrl || "http://localhost:1234/v1";
    env.OPENAI_MODEL    = model   || "local-model";
    env.ANTHROPIC_MODEL = env.OPENAI_MODEL;
  }

  if (provider === "github-models") {
    env.CLAUDE_CODE_USE_GITHUB = "1";
    if (apiKey) {
      env.GITHUB_TOKEN        = apiKey;
      env.GITHUB_MODELS_TOKEN = apiKey;
    }
    if (model) {
      env.GITHUB_MODEL    = model;
      env.ANTHROPIC_MODEL = model;
    }
  }

  if (provider === "codex") {
    // Codex usa autenticacao/configuracao existente do ambiente OpenClaude.
    // Nao sobrescreve variaveis — as credenciais ja devem estar no processo.
    env.ZETA_AI_PROVIDER = "codex";
    if (apiKey) env.CODEX_API_KEY = apiKey;
  }

  if (provider === "custom-openai") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey)  env.OPENAI_API_KEY = apiKey;
    if (baseUrl) env.OPENAI_BASE_URL = baseUrl;
    if (model) {
      env.OPENAI_MODEL    = model;
      env.ANTHROPIC_MODEL = model;
    }
  }

  // ── Providers OpenAI-compatible adicionais ───────────────────────

  if (provider === "xai") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL  = baseUrl || "https://api.x.ai/v1";
    env.OPENAI_MODEL     = model   || "grok-4.3";
    env.ANTHROPIC_MODEL  = env.OPENAI_MODEL;
  }

  if (provider === "venice") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL  = baseUrl || "https://api.venice.ai/api/v1";
    env.OPENAI_MODEL     = model   || "venice-uncensored";
    env.ANTHROPIC_MODEL  = env.OPENAI_MODEL;
  }

  if (provider === "xiaomi-mimo") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL  = baseUrl || "https://api.xiaomimimo.com/v1";
    env.OPENAI_MODEL     = model   || "mimo-v2.5-pro";
    env.ANTHROPIC_MODEL  = env.OPENAI_MODEL;
  }

  if (provider === "groq") {
    env.CLAUDE_CODE_USE_OPENAI = "1";
    if (apiKey) env.OPENAI_API_KEY = apiKey;
    env.OPENAI_BASE_URL  = baseUrl || "https://api.groq.com/openai/v1";
    env.OPENAI_MODEL     = model   || "llama-3.3-70b-versatile";
    env.ANTHROPIC_MODEL  = env.OPENAI_MODEL;
  }
}

// ── buildOpenClaudeEnv ───────────────────────────────────────────────
// Sessao unica: herda process.env e limpa chaves de provider anteriores.

export function buildOpenClaudeEnv(settings: AppSettings): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };

  clearProviderEnv(env);

  env.OPENCLAUDE_DESKTOP_LANGUAGE = "pt-BR";
  env.ZETA_AI_DESKTOP             = "1";
  env.NO_COLOR                    = "1";
  env.FORCE_COLOR                 = "0";
  env.GRPC_HOST                   = env.GRPC_HOST || "127.0.0.1";

  if (truthy(settings.firecrawlApiKey)) {
    env.FIRECRAWL_API_KEY = clean(settings.firecrawlApiKey);
  }

  applyProviderEnv(env, {
    provider: settings.provider,
    model:    settings.model,
    apiKey:   settings.apiKey,
    baseUrl:  settings.baseUrl
  });

  applyThinkingEnv(env, settings.thinkingLevel);

  return env;
}

// ── buildRuntimeEnv ──────────────────────────────────────────────────
// Multiplos runtimes: env isolado (sem herdar process.env) com porta gRPC.

export function buildRuntimeEnv(input: RuntimeEnvInput, port: number): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};

  env.OPENCLAUDE_DESKTOP_LANGUAGE         = "pt-BR";
  env.ZETA_AI_DESKTOP                     = "1";
  env.NO_COLOR                            = "1";
  env.FORCE_COLOR                         = "0";
  env.GRPC_HOST                           = "127.0.0.1";
  env.GRPC_PORT                           = String(port);
  // Impede que start-grpc.ts leia .openclaude-profile.json e sobrescreva env
  env.CLAUDE_CODE_PROVIDER_PROFILE_ENV_APPLIED = "1";

  applyProviderEnv(env, input);

  applyThinkingEnv(env, input.thinkingLevel);

  return env;
}

// ── Thinking / Raciocinio ────────────────────────────────────────────

function applyThinkingEnv(env: NodeJS.ProcessEnv, level?: string): void {
  switch (level) {
    case "off":
      env.CLAUDE_CODE_DISABLE_THINKING = "1";
      break;
    case "low":
      env.MAX_THINKING_TOKENS = "2000";
      break;
    case "high":
      env.MAX_THINKING_TOKENS = "16000";
      break;
    case "max":
      env.MAX_THINKING_TOKENS = "32000";
      break;
    case "medium":
    default:
      // deixa o OpenClaude decidir o padrao
      break;
  }
}

// ── Arquivo de auditoria ─────────────────────────────────────────────

export function writeDesktopEnvFile(openClaudePath: string, settings: AppSettings) {
  if (!settings.syncEnvFile) return null;

  const filePath = path.join(openClaudePath, ".env.zeta-ai-desktop");
  const lines = [
    "# Gerado pelo Zeta AI Desktop.",
    "# Este arquivo e apenas referencia/auditoria. Ao iniciar pela GUI, as variaveis sao passadas diretamente ao processo.",
    `ZETA_AI_PROVIDER=${escapeEnv(settings.provider)}`,
    `ZETA_AI_MODEL=${escapeEnv(settings.model)}`,
    `OPENCLAUDE_DESKTOP_LANGUAGE=pt-BR`
  ];

  const env = buildOpenClaudeEnv(settings);
  const keys = [
    "CLAUDE_CODE_USE_OPENAI",
    "CLAUDE_CODE_USE_GITHUB",
    "CLAUDE_CODE_USE_GEMINI",
    "OPENAI_BASE_URL",
    "OPENAI_MODEL",
    "ANTHROPIC_MODEL",
    "GEMINI_MODEL",
    "GITHUB_MODEL"
  ];

  for (const key of keys) {
    if (truthy(env[key])) lines.push(`${key}=${escapeEnv(env[key])}`);
  }

  if (truthy(settings.apiKey))         lines.push("# API key configurada na GUI. Por seguranca, a chave nao e escrita neste arquivo de auditoria.");
  if (truthy(settings.firecrawlApiKey)) lines.push("# Firecrawl API key configurada na GUI. Por seguranca, a chave nao e escrita neste arquivo de auditoria.");

  fs.writeFileSync(filePath, `${maskSensitiveText(lines.join("\n"), secretValues(settings))}\n`, "utf8");
  return filePath;
}

// ── Perfis de launch do OpenClaude ──────────────────────────────────

export function writeOpenClaudeLaunchProfile(openClaudePath: string, settings: AppSettings) {
  const provider = settings.provider;

  if (!["openrouter", "openai", "deepseek", "ollama", "lmstudio", "custom-openai", "xai", "venice", "xiaomi-mimo", "groq"].includes(provider)) {
    return null;
  }

  const env = buildOpenClaudeEnv(settings);
  const profile = {
    profile:    provider === "ollama" ? "ollama" : "openai",
    env:        { OPENAI_BASE_URL: env.OPENAI_BASE_URL, OPENAI_MODEL: env.OPENAI_MODEL },
    createdAt:  new Date().toISOString(),
    managedBy:  "Zeta AI Desktop"
  };

  const filePath = path.join(openClaudePath, ".openclaude-profile.json");
  fs.writeFileSync(filePath, `${JSON.stringify(profile, null, 2)}\n`, "utf8");
  return filePath;
}

export function writeRuntimeLaunchProfile(openClaudePath: string, input: RuntimeEnvInput) {
  const provider = clean(input.provider);
  const filePath  = path.join(openClaudePath, ".openclaude-profile.json");

  const usesProfile = ["openrouter", "openai", "deepseek", "ollama", "lmstudio", "custom-openai", "xai", "venice", "xiaomi-mimo", "groq"].includes(provider);

  if (!usesProfile) {
    try { fs.unlinkSync(filePath); } catch { /* ok */ }
    return null;
  }

  const env = buildRuntimeEnv(input, 0);
  const profile = {
    profile:    provider === "ollama" ? "ollama" : "openai",
    env:        { OPENAI_BASE_URL: env.OPENAI_BASE_URL, OPENAI_MODEL: env.OPENAI_MODEL },
    createdAt:  new Date().toISOString(),
    managedBy:  "Zeta AI Desktop RuntimeManager"
  };

  fs.writeFileSync(filePath, `${JSON.stringify(profile, null, 2)}\n`, "utf8");
  return filePath;
}
