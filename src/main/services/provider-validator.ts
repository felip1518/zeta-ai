import type { AppSettings, ProviderId } from "../types";
import { getFallbackModel, getProviderMeta, getStaticModels, type ModelOption } from "./provider-registry";

export type ProviderErrorKind =
  | "missing-api-key"
  | "invalid-api-key"
  | "insufficient-credits"
  | "invalid-model"
  | "rate-limited"
  | "provider-down"
  | "local-server-offline"
  | "network-error"
  | "unknown";

export type ProviderValidationResult = {
  ok: boolean;
  provider: ProviderId;
  model: string;
  status?: number;
  code?: number | string;
  kind?: ProviderErrorKind;
  title: string;
  message: string;
  suggestion?: string;
  suggestedModel?: string;
  models?: ModelOption[];
  raw?: string;
};

type ValidateOptions = {
  testCompletion?: boolean;
  timeoutMs?: number;
};

function clean(value?: string) {
  return String(value || "").trim();
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function joinUrl(base: string, suffix: string) {
  return `${trimTrailingSlash(base)}${suffix.startsWith("/") ? suffix : `/${suffix}`}`;
}

async function fetchWithTimeout(url: string, init: any = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonSafe(response: Response) {
  const text = await response.text();
  if (!text) return { text, json: null as any };
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null as any };
  }
}

function responseMessage(status: number, parsed: any, text: string) {
  return String(parsed?.error?.message || parsed?.message || text || `HTTP ${status}`).slice(0, 1600);
}

export function makeFriendlyProviderError(args: {
  provider: ProviderId;
  model?: string;
  status?: number;
  code?: number | string;
  message: string;
}): ProviderValidationResult {
  const provider = args.provider;
  const model    = clean(args.model);
  const message  = String(args.message || "Erro desconhecido.");
  const lower    = message.toLowerCase();
  const status   = Number(args.status || args.code || 0) || undefined;

  if (
    status === 401 ||
    lower.includes("unauthorized") ||
    lower.includes("user not found") ||
    lower.includes("invalid api key") ||
    lower.includes("api key not valid") ||
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("authentication_error")
  ) {
    return {
      ok: false, provider, model, status, code: args.code,
      kind: "invalid-api-key",
      title: "API key inválida ou não autenticada",
      message: "O provider recusou a autenticação. Verifique se a API key está correta, sem espaços/quebras de linha, e se pertence à conta certa.",
      suggestion: "Abra Configurações, cole novamente a chave, salve, pare e inicie o OpenClaude pela GUI.",
      raw: message
    };
  }

  if (status === 402 || lower.includes("insufficient credit") || lower.includes("payment required")) {
    return {
      ok: false, provider, model, status, code: args.code,
      kind: "insufficient-credits",
      title: "Crédito insuficiente ou limite bloqueado pelo provider",
      message: "O provider aceitou a chave, mas bloqueou a requisição por falta de créditos ou limite diário.",
      suggestion: provider === "openrouter"
        ? "No OpenRouter, alguns modelos :free exigem conta válida. Teste openrouter/free ou adicione créditos."
        : "Adicione créditos ou use outro modelo/provider.",
      suggestedModel: provider === "openrouter" ? "openrouter/free" : undefined,
      raw: message
    };
  }

  if (status === 404 || (lower.includes("model") && (lower.includes("not found") || lower.includes("invalid") || lower.includes("doesn't exist")))) {
    return {
      ok: false, provider, model, status, code: args.code,
      kind: "invalid-model",
      title: "Modelo inválido ou indisponível",
      message: `O modelo ${model || "selecionado"} não foi aceito pelo provider.`,
      suggestion: "Escolha um modelo da lista compatível ou clique em Atualizar modelos.",
      suggestedModel: getFallbackModel(provider),
      raw: message
    };
  }

  if (status === 429 || lower.includes("rate limit")) {
    return {
      ok: false, provider, model, status, code: args.code,
      kind: "rate-limited",
      title: "Limite de requisições atingido",
      message: "O provider recusou a chamada por limite de uso/rate limit.",
      suggestion: "Aguarde o reset do limite, troque de modelo ou use outro provider.",
      raw: message
    };
  }

  if ([500, 502, 503, 504, 529].includes(status || 0) || lower.includes("overloaded") || lower.includes("unavailable")) {
    return {
      ok: false, provider, model, status, code: args.code,
      kind: "provider-down",
      title: "Provider indisponível ou sobrecarregado",
      message: "O provider retornou erro temporário.",
      suggestion: "Tente novamente, troque de modelo ou ative um fallback.",
      raw: message
    };
  }

  return {
    ok: false, provider, model, status, code: args.code,
    kind: "unknown",
    title: "Erro do provider",
    message,
    suggestion: "Verifique provider, modelo, base URL e API key.",
    raw: message
  };
}

// ── Helpers de URL/headers ───────────────────────────────────────────

function baseUrlFor(settings: AppSettings) {
  const meta = getProviderMeta(settings.provider);
  return clean(settings.baseUrl) || meta.defaultBaseUrl || "";
}

function selectedModel(settings: AppSettings) {
  return clean(settings.model) || getProviderMeta(settings.provider).defaultModel;
}

function headersFor(settings: AppSettings): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = clean(settings.apiKey);
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (settings.provider === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost";
    headers["X-Title"]     = "Zeta AI Desktop";
  }
  return headers;
}

function anthropicHeadersFor(settings: AppSettings): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type":    "application/json",
    "anthropic-version": "2023-06-01"
  };
  const apiKey = clean(settings.apiKey);
  if (apiKey) headers["x-api-key"] = apiKey;
  return headers;
}

function geminiHeadersFor(settings: AppSettings): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = clean(settings.apiKey);
  if (apiKey) headers["x-goog-api-key"] = apiKey;
  return headers;
}

function geminiModelPath(model: string) {
  const cleanModel = clean(model);
  return cleanModel.startsWith("models/") ? cleanModel : `models/${cleanModel}`;
}

function geminiModelId(name: string) {
  return clean(name).replace(/^models\//, "");
}

// ── listProviderModels ───────────────────────────────────────────────

export async function listProviderModels(settings: AppSettings, timeoutMs = 10000): Promise<ModelOption[]> {
  const provider = settings.provider;
  const meta     = getProviderMeta(provider);
  const fallback = getStaticModels(provider);

  // ── Anthropic ──────────────────────────────────────────────────────
  if (provider === "anthropic") {
    const baseUrl = baseUrlFor(settings) || "https://api.anthropic.com";
    const apiKey  = clean(settings.apiKey);
    if (!apiKey) return fallback;

    try {
      const response = await fetchWithTimeout(
        joinUrl(baseUrl, "/v1/models"),
        { method: "GET", headers: anthropicHeadersFor(settings) },
        timeoutMs
      );

      if (!response.ok) return fallback;
      const { json } = await readJsonSafe(response);
      const data     = Array.isArray(json?.data) ? json.data : [];

      const models = data
        .map((item: any) => {
          const id = String(item?.id || "").trim();
          if (!id || !id.startsWith("claude")) return null;
          // Filtra modelos de snapshot antigos (ex: claude-3-haiku-20240307)
          // mas mantém os de versão nova (claude-sonnet-4-6, claude-opus-4-6)
          return {
            id,
            label: item?.display_name ? `${item.display_name} (${id})` : id,
            toolUseHint: "bom" as const
          };
        })
        .filter(Boolean) as ModelOption[];

      // Merge com estáticos garantindo que modelos novos apareçam primeiro
      const merged = [...models, ...fallback].reduce<ModelOption[]>((acc, model) => {
        if (!acc.some((item) => item.id === model.id)) acc.push(model);
        return acc;
      }, []);

      return merged.sort((a, b) => b.id.localeCompare(a.id));
    } catch {
      return fallback;
    }
  }

  // ── Gemini ─────────────────────────────────────────────────────────
  if (provider === "gemini") {
    const baseUrl = baseUrlFor(settings);
    const apiKey  = clean(settings.apiKey);
    if (!baseUrl || !apiKey) return fallback;

    try {
      const response = await fetchWithTimeout(
        joinUrl(baseUrl, "/models"),
        { method: "GET", headers: geminiHeadersFor(settings) },
        timeoutMs
      );

      if (!response.ok) return fallback;
      const { json } = await readJsonSafe(response);
      const data     = Array.isArray(json?.models) ? json.models : [];

      const models = data
        .map((item: any) => {
          const id      = geminiModelId(item?.name || "");
          if (!id) return null;
          const methods = Array.isArray(item?.supportedGenerationMethods) ? item.supportedGenerationMethods : [];
          if (!methods.includes("generateContent")) return null;
          return {
            id,
            label: item?.displayName ? `${item.displayName} (${id})` : id,
            toolUseHint: "desconhecido" as const
          };
        })
        .filter(Boolean) as ModelOption[];

      const merged = [...models, ...fallback].reduce<ModelOption[]>((acc, model) => {
        if (!acc.some((item) => item.id === model.id)) acc.push(model);
        return acc;
      }, []);

      return merged.sort((a, b) => a.id.localeCompare(b.id));
    } catch {
      return fallback;
    }
  }

  // ── OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio...) ──
  if (!meta.openAiCompatible) return fallback;

  const baseUrl = baseUrlFor(settings);
  if (!baseUrl) return fallback;

  try {
    const response = await fetchWithTimeout(
      joinUrl(baseUrl, "/models"),
      { method: "GET", headers: headersFor(settings) },
      timeoutMs
    );

    if (!response.ok) return fallback;
    const { json } = await readJsonSafe(response);
    const data     = Array.isArray(json?.data) ? json.data : [];

    const models = data
      .map((item: any) => {
        const id = String(item?.id || "").trim();
        if (!id) return null;
        const promptPrice     = Number(item?.pricing?.prompt     ?? NaN);
        const completionPrice = Number(item?.pricing?.completion ?? NaN);
        const isFree = id.endsWith(":free") || id === "openrouter/free" || (promptPrice === 0 && completionPrice === 0);
        return {
          id,
          label: item?.name ? `${item.name} (${id})` : id,
          free: isFree,
          toolUseHint: "desconhecido" as const
        };
      })
      .filter(Boolean) as ModelOption[];

    const merged = [...models, ...fallback].reduce<ModelOption[]>((acc, model) => {
      if (!acc.some((item) => item.id === model.id)) acc.push(model);
      return acc;
    }, []);

    return merged.sort((a, b) =>
      Number(Boolean(b.free)) - Number(Boolean(a.free)) || a.id.localeCompare(b.id)
    );
  } catch {
    return fallback;
  }
}

// ── Validadores por provider ─────────────────────────────────────────

async function validateAnthropic(settings: AppSettings, options: ValidateOptions): Promise<ProviderValidationResult> {
  const provider  = settings.provider;
  const meta      = getProviderMeta(provider);
  const model     = selectedModel(settings);
  const baseUrl   = baseUrlFor(settings) || "https://api.anthropic.com";
  const apiKey    = clean(settings.apiKey);

  if (!apiKey) {
    return {
      ok: false, provider, model,
      kind: "missing-api-key",
      title: "API key obrigatória",
      message: "Anthropic precisa de API key (sk-ant-...) para validar e enviar requisições.",
      suggestion: "Cole sua chave em Configurações e salve."
    };
  }

  // Busca lista de modelos via /v1/models
  const models = await listProviderModels(settings, options.timeoutMs || 10000);

  if (options.testCompletion === false) {
    return {
      ok: true, provider, model,
      title: "Anthropic configurado",
      message: "Configuração básica aceita.",
      models
    };
  }

  // Teste real de completion
  try {
    const response = await fetchWithTimeout(
      joinUrl(baseUrl, "/v1/messages"),
      {
        method: "POST",
        headers: anthropicHeadersFor(settings),
        body: JSON.stringify({
          model,
          max_tokens: 5,
          messages: [{ role: "user", content: "Responda apenas: OK" }]
        })
      },
      options.timeoutMs || 15000
    );

    const { text, json } = await readJsonSafe(response);

    if (!response.ok) {
      return {
        ...makeFriendlyProviderError({
          provider,
          model,
          status: response.status,
          code:   json?.error?.type,
          message: responseMessage(response.status, json, text)
        }),
        models
      };
    }

    return {
      ok: true, provider, model,
      status: response.status,
      title:  "API key validada",
      message: "Anthropic respondeu corretamente ao teste mínimo.",
      models
    };
  } catch (error) {
    return {
      ok: false, provider, model,
      kind: "network-error",
      title: "Falha de rede ao validar Anthropic",
      message: error instanceof Error ? error.message : "Erro de rede desconhecido.",
      suggestion: "Verifique conexão e firewall. Base URL padrão: https://api.anthropic.com"
    };
  }
}

async function validateGemini(settings: AppSettings, options: ValidateOptions): Promise<ProviderValidationResult> {
  const provider = settings.provider;
  const meta     = getProviderMeta(provider);
  const model    = selectedModel(settings);
  const baseUrl  = baseUrlFor(settings);

  if (meta.requiresApiKey && !clean(settings.apiKey)) {
    return {
      ok: false, provider, model,
      kind: "missing-api-key",
      title: "API key obrigatória",
      message: `${meta.label} precisa de API key/token para validar e enviar requisições.`,
      suggestion: "Cole a chave em Configurações e salve."
    };
  }

  if (!baseUrl) {
    return {
      ok: false, provider, model,
      kind: "network-error",
      title: "Base URL não configurada",
      message: "Gemini precisa da Base URL da API Generative Language.",
      suggestion: "Use https://generativelanguage.googleapis.com/v1beta."
    };
  }

  const models    = await listProviderModels(settings, options.timeoutMs);
  const knownIds  = new Set(models.map((item) => item.id));
  if (models.length > 0 && !knownIds.has(model)) {
    return {
      ok: false, provider, model,
      kind: "invalid-model",
      title: "Modelo não encontrado na lista do Gemini",
      message: `O modelo ${model} não apareceu na lista de modelos compatíveis do Gemini.`,
      suggestion: "Use a lista de modelos ou clique em Atualizar modelos.",
      suggestedModel: getFallbackModel(provider, models),
      models
    };
  }

  if (options.testCompletion === false) {
    return { ok: true, provider, model, title: "Gemini validado", message: "Configuração básica validada.", models };
  }

  try {
    const response = await fetchWithTimeout(
      joinUrl(baseUrl, `/${geminiModelPath(model)}:generateContent`),
      {
        method: "POST",
        headers: geminiHeadersFor(settings),
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Responda apenas OK." }] }],
          generationConfig: { maxOutputTokens: 3, temperature: 0 }
        })
      },
      options.timeoutMs || 15000
    );

    const { text, json } = await readJsonSafe(response);
    if (!response.ok) {
      return { ...makeFriendlyProviderError({ provider, model, status: response.status, code: json?.error?.code, message: responseMessage(response.status, json, text) }), models };
    }

    return { ok: true, provider, model, status: response.status, title: "API key validada", message: "O Gemini respondeu corretamente ao teste mínimo.", models };
  } catch (error) {
    return {
      ok: false, provider, model,
      kind: "network-error",
      title: "Falha de rede ao validar Gemini",
      message: error instanceof Error ? error.message : "Erro de rede desconhecido.",
      suggestion: "Verifique conexão, Base URL e firewall."
    };
  }
}

async function validateOpenAiCompatible(settings: AppSettings, options: ValidateOptions): Promise<ProviderValidationResult> {
  const provider = settings.provider;
  const meta     = getProviderMeta(provider);
  const model    = selectedModel(settings);
  const baseUrl  = baseUrlFor(settings);

  if (meta.requiresApiKey && !clean(settings.apiKey)) {
    return {
      ok: false, provider, model,
      kind: "missing-api-key",
      title: "API key obrigatória",
      message: `${meta.label} precisa de API key/token para validar e enviar requisições.`,
      suggestion: "Cole a chave em Configurações e salve."
    };
  }

  if (!baseUrl) {
    return {
      ok: false, provider, model,
      kind: "network-error",
      title: "Base URL não configurada",
      message: "Este provider precisa de uma Base URL compatível com OpenAI /v1.",
      suggestion: "Informe a Base URL em Configurações."
    };
  }

  const models   = await listProviderModels(settings, options.timeoutMs);
  const knownIds = new Set(models.map((item) => item.id));
  if (models.length > 0 && !knownIds.has(model) && provider !== "custom-openai" && provider !== "lmstudio") {
    return {
      ok: false, provider, model,
      kind: "invalid-model",
      title: "Modelo não encontrado na lista do provider",
      message: `O modelo ${model} não apareceu na lista de modelos compatíveis de ${meta.label}.`,
      suggestion: "Use a lista de modelos ou clique em Atualizar modelos.",
      suggestedModel: getFallbackModel(provider, models),
      models
    };
  }

  if (options.testCompletion === false) {
    return { ok: true, provider, model, title: "Provider validado", message: "Configuração básica validada.", models };
  }

  try {
    const response = await fetchWithTimeout(
      joinUrl(baseUrl, "/chat/completions"),
      {
        method: "POST",
        headers: headersFor(settings),
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Responda apenas OK." }],
          max_tokens: 3,
          temperature: 0
        })
      },
      options.timeoutMs || 15000
    );

    const { text, json } = await readJsonSafe(response);
    if (!response.ok) {
      return { ...makeFriendlyProviderError({ provider, model, status: response.status, code: json?.error?.code, message: responseMessage(response.status, json, text) }), models };
    }

    return { ok: true, provider, model, status: response.status, title: "API key validada", message: "O provider respondeu corretamente ao teste mínimo.", models };
  } catch (error) {
    const isLocal = meta.local;
    return {
      ok: false, provider, model,
      kind: isLocal ? "local-server-offline" : "network-error",
      title: isLocal ? "Servidor local não respondeu" : "Falha de rede ao validar provider",
      message: error instanceof Error ? error.message : "Erro de rede desconhecido.",
      suggestion: isLocal
        ? "Verifique se Ollama/LM Studio está aberto e expondo API OpenAI-compatible."
        : "Verifique conexão, Base URL e firewall."
    };
  }
}

// ── Dispatcher principal ─────────────────────────────────────────────

export async function validateProviderSettings(settings: AppSettings, options: ValidateOptions = {}): Promise<ProviderValidationResult> {
  const provider = settings.provider;
  const meta     = getProviderMeta(provider);
  const model    = selectedModel(settings);

  if (provider === "anthropic") {
    return validateAnthropic(settings, { testCompletion: true, timeoutMs: 15000, ...options });
  }

  if (provider === "gemini") {
    return validateGemini(settings, { testCompletion: true, timeoutMs: 15000, ...options });
  }

  if (meta.openAiCompatible) {
    return validateOpenAiCompatible(settings, { testCompletion: true, timeoutMs: 15000, ...options });
  }

  // Providers sem validação HTTP direta (github-models, codex)
  if (meta.requiresApiKey && !clean(settings.apiKey)) {
    return {
      ok: false, provider, model,
      kind: "missing-api-key",
      title: "API key obrigatória",
      message: `${meta.label} precisa de API key/token.`,
      suggestion: "Cole a chave em Configurações e salve."
    };
  }

  return {
    ok: true, provider, model,
    title: "Configuração aceita",
    message: "Provider sem validação HTTP direta nesta versão. A validação completa ocorrerá no OpenClaude.",
    models: getStaticModels(provider)
  };
}

export function formatValidationForChat(result: ProviderValidationResult) {
  if (result.ok) return result.message;
  const lines = [`### ${result.title}`, "", result.message];
  if (result.status || result.code) lines.push("", `Código: \`${result.status || result.code}\``);
  if (result.model) lines.push(`Modelo: \`${result.model}\``);
  if (result.suggestion) lines.push("", `**Como resolver:** ${result.suggestion}`);
  if (result.suggestedModel) lines.push("", `Modelo sugerido: \`${result.suggestedModel}\``);
  if (result.raw && result.raw !== result.message) {
    lines.push("", `<details><summary>Detalhe técnico</summary>\n\n\`\`\`txt\n${result.raw.slice(0, 1200)}\n\`\`\`\n</details>`);
  }
  return lines.join("\n");
}
