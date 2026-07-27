// Tipos compartilhados entre os componentes do renderer.
// Centralizados aqui para evitar redefinições duplicadas em App.tsx e SettingsPanel.tsx.
// IMPORTANTE: este arquivo nao pode importar nada de Node.js ou do processo main.

export type ProviderId =
  | "anthropic"
  | "gemini"
  | "openai"
  | "deepseek"
  | "openrouter"
  | "ollama"
  | "lmstudio"
  | "github-models"
  | "codex"
  | "custom-openai"
  | "xai"
  | "venice"
  | "xiaomi-mimo"
  | "groq";

export type PermissionMode = "perguntar" | "negar" | "permitir";

export type ThinkingLevel = "off" | "low" | "medium" | "high" | "max";

export type Settings = {
  openClaudePath?: string;
  workspacePath?: string;
  protoPath?: string;
  grpcTarget: string;
  provider: ProviderId;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  providerApiKeys?: Partial<Record<ProviderId, string>>;
  firecrawlApiKey?: string;
  permissionMode: PermissionMode;
  language: "pt-BR";
  syncEnvFile: boolean;
  sendModelOverGrpc: boolean;
  validateBeforeSend: boolean;
  autoFallbackModel: boolean;
  killPortOnStop: boolean;
  thinkingLevel: ThinkingLevel;
  orchestratorCeoAgent?: { provider: ProviderId; model: string };
  orchestratorAgentModels?: Array<{ provider: ProviderId; model: string }>;
};

export type ModelOption = {
  id: string;
  label: string;
  free?: boolean;
  toolUseHint?: "bom" | "limitado" | "desconhecido";
};

export type ProviderValidationResult = {
  ok: boolean;
  title: string;
  message: string;
  suggestion?: string;
  suggestedModel?: string;
  status?: number;
  code?: number | string;
  models?: ModelOption[];
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic:      "Anthropic (Claude)",
  gemini:         "Gemini",
  openai:         "OpenAI",
  deepseek:       "DeepSeek",
  openrouter:     "OpenRouter",
  ollama:         "Ollama",
  lmstudio:       "LM Studio",
  "github-models": "GitHub Models",
  codex:          "Codex",
  "custom-openai": "OpenAI compatível",
  xai:             "xAI (Grok)",
  venice:          "Venice",
  "xiaomi-mimo":   "Xiaomi MiMo",
  groq:            "Groq"
};

export const FALLBACK_SETTINGS: Settings = {
  grpcTarget:         "127.0.0.1:50051",
  provider:           "gemini",
  model:              "gemini-3-flash-preview",
  baseUrl:            "",
  apiKey:             "",
  providerApiKeys:    {},
  firecrawlApiKey:    "",
  permissionMode:     "perguntar",
  language:           "pt-BR",
  syncEnvFile:        true,
  sendModelOverGrpc:  false,
  validateBeforeSend: false,
  autoFallbackModel:  true,
  killPortOnStop:     true,
  thinkingLevel:      "medium"
};
