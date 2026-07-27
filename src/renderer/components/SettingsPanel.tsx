import { FormEvent, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, KeyRound, ListChecks, RefreshCw, Save, ServerCog, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "./Button";
import {
  type ProviderId,
  type PermissionMode,
  type Settings,
  type ModelOption,
  type ProviderValidationResult
} from "../types/shared";

const PROVIDERS: Array<{ id: ProviderId; label: string; hint: string; defaultModel: string; defaultBaseUrl?: string; models: ModelOption[] }> = [
  { id: "anthropic", label: "Anthropic (Claude)", hint: "API oficial Anthropic — clique em Atualizar modelos para ver todos disponíveis", defaultModel: "claude-sonnet-4-6", defaultBaseUrl: "https://api.anthropic.com", models: [
    { id: "claude-sonnet-4-6",          label: "Claude Sonnet 4.6" },
    { id: "claude-opus-4-7",            label: "Claude Opus 4.7" },
    { id: "claude-opus-4-6",            label: "Claude Opus 4.6" },
    { id: "claude-haiku-4-5-20251001",  label: "Claude Haiku 4.5" },
    { id: "claude-sonnet-4-5",          label: "Claude Sonnet 4.5" },
    { id: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet (legacy)" },
    { id: "claude-3-5-haiku-20241022",  label: "Claude 3.5 Haiku (legacy)" }
  ] },
  { id: "gemini", label: "Gemini", hint: "Google AI Studio / Gemini API", defaultModel: "gemini-3-flash-preview", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", models: [
    { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }
  ] },
  { id: "openai", label: "OpenAI", hint: "API oficial compatível com OpenAI", defaultModel: "gpt-4o-mini", defaultBaseUrl: "https://api.openai.com/v1", models: [
    { id: "gpt-5.4", label: "GPT-5.4" },
    { id: "gpt-5-mini", label: "GPT-5 Mini" },
    { id: "gpt-4o", label: "GPT-4o" },
    { id: "gpt-4o-mini", label: "GPT-4o Mini" }
  ] },
  { id: "deepseek", label: "DeepSeek", hint: "Usa compatibilidade OpenAI", defaultModel: "deepseek-chat", defaultBaseUrl: "https://api.deepseek.com/v1", models: [
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
    { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash" },
    { id: "deepseek-chat", label: "DeepSeek Chat" },
    { id: "deepseek-reasoner", label: "DeepSeek Reasoner" }
  ] },
  { id: "openrouter", label: "OpenRouter", hint: "Roteador para vários modelos", defaultModel: "openrouter/free", defaultBaseUrl: "https://openrouter.ai/api/v1", models: [
    { id: "openrouter/free", label: "OpenRouter Free Router", free: true },
    { id: "nvidia/nemotron-3-super-120b-a12b:free", label: "NVIDIA Nemotron 3 Super 120B A12B", free: true },
    { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B Instruct", free: true },
    { id: "google/gemini-2.0-flash-exp:free", label: "Gemini 2.0 Flash Exp", free: true },
    { id: "mistralai/mistral-7b-instruct:free", label: "Mistral 7B Instruct", free: true },
    { id: "openai/gpt-4o-mini", label: "OpenAI GPT-4o Mini" }
  ] },
  { id: "ollama", label: "Ollama local", hint: "Servidor local Ollama", defaultModel: "qwen2.5-coder:7b", defaultBaseUrl: "http://localhost:11434/v1", models: [
    { id: "qwen2.5-coder:7b", label: "Qwen2.5 Coder 7B" },
    { id: "qwen2.5-coder:14b", label: "Qwen2.5 Coder 14B" },
    { id: "qwen3-coder:30b", label: "Qwen3 Coder 30B" },
    { id: "deepseek-coder-v2:16b", label: "DeepSeek Coder V2 16B" }
  ] },
  { id: "lmstudio", label: "LM Studio", hint: "Servidor local OpenAI-compatible", defaultModel: "local-model", defaultBaseUrl: "http://localhost:1234/v1", models: [{ id: "local-model", label: "Modelo local carregado" }] },
  { id: "github-models", label: "GitHub Models", hint: "Token GitHub / modelos GitHub", defaultModel: "gpt-4o-mini", models: [{ id: "gpt-4o-mini", label: "GPT-4o Mini" }, { id: "gpt-4o", label: "GPT-4o" }] },
  { id: "codex", label: "Codex", hint: "Usa autenticação/configuração existente do Codex/OpenClaude", defaultModel: "codex", models: [{ id: "codex", label: "Codex / configuração existente" }] },
  { id: "custom-openai", label: "OpenAI compatível", hint: "Base URL personalizada /v1", defaultModel: "modelo-personalizado", defaultBaseUrl: "", models: [{ id: "modelo-personalizado", label: "Modelo personalizado" }] },
  { id: "xai", label: "xAI (Grok)", hint: "API xAI — Grok 4.3, Grok 4, Grok 3", defaultModel: "grok-4.3", defaultBaseUrl: "https://api.x.ai/v1", models: [
    { id: "grok-4.3", label: "Grok 4.3" },
    { id: "grok-4", label: "Grok 4" },
    { id: "grok-3", label: "Grok 3" }
  ] },
  { id: "venice", label: "Venice", hint: "API Venice — modelos sem censura", defaultModel: "venice-uncensored", defaultBaseUrl: "https://api.venice.ai/api/v1", models: [
    { id: "venice-uncensored", label: "Venice Uncensored" }
  ] },
  { id: "xiaomi-mimo", label: "Xiaomi MiMo", hint: "API Xiaomi MiMo — modelos multimodais", defaultModel: "mimo-v2.5-pro", defaultBaseUrl: "https://api.xiaomimimo.com/v1", models: [
    { id: "mimo-v2.5-pro", label: "MiMo V2.5 Pro" },
    { id: "mimo-v2-pro", label: "MiMo V2 Pro" },
    { id: "mimo-v2.5", label: "MiMo V2.5" },
    { id: "mimo-v2-omni", label: "MiMo V2 Omni" },
    { id: "mimo-v2-flash", label: "MiMo V2 Flash" }
  ] },
  { id: "groq", label: "Groq", hint: "API Groq — inferência rápida", defaultModel: "llama-3.3-70b-versatile", defaultBaseUrl: "https://api.groq.com/openai/v1", models: [
    { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile" },
    { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant" },
    { id: "mixtral-8x7b-32768", label: "Mixtral 8x7B" },
    { id: "gemma2-9b-it", label: "Gemma 2 9B" }
  ] }
];

const FEATURES = [
  "Validação de API key antes de iniciar/enviar",
  "Detecção automática de 401, 402, 404, 429 e 5xx",
  "Fallback automático de modelo quando aplicável",
  "Bash / comandos locais com permissão",
  "Leitura, edição e criação de arquivos",
  "Grep, glob e busca em projeto",
  "Agentes, tarefas e workflows do OpenClaude",
  "MCP e ferramentas externas configuradas no OpenClaude",
  "WebSearch/WebFetch; Firecrawl opcional",
  "Streaming por gRPC e eventos de tool call",
  "Encerramento reforçado do processo OpenClaude no Windows"
];

export function SettingsPanel({
  settings,
  onSave
}: {
  settings: Settings;
  onSave: (settings: Partial<Settings>) => Promise<void>;
}) {
  const [form, setForm] = useState<Settings>(settings);
  const [saved, setSaved] = useState(false);
  const [showProviderKeys, setShowProviderKeys] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<ProviderValidationResult | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const providerMeta = useMemo(() => PROVIDERS.find((provider) => provider.id === form.provider) || PROVIDERS[0], [form.provider]);
  const modelOptions = models.length > 0 ? models : providerMeta.models;

  useEffect(() => {
    setModels(providerMeta.models);
    setValidation(null);
  }, [providerMeta]);

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSaved(false);
    setValidation(null);
    setForm((current) => {
      if (key === "apiKey") {
        return {
          ...current,
          apiKey: String(value || ""),
          providerApiKeys: {
            ...(current.providerApiKeys || {}),
            [current.provider]: String(value || "")
          }
        };
      }
      return { ...current, [key]: value };
    });
  }

  function updateProviderKey(providerId: ProviderId, value: string) {
    setSaved(false);
    setForm((current) => ({
      ...current,
      providerApiKeys: {
        ...(current.providerApiKeys || {}),
        [providerId]: value
      },
      // Se for o provider principal, sincroniza a apiKey principal também
      ...(providerId === current.provider ? { apiKey: value } : {})
    }));
  }

  function changeProvider(providerId: ProviderId) {
    const meta = PROVIDERS.find((provider) => provider.id === providerId) || PROVIDERS[0];
    setSaved(false);
    setValidation(null);
    setModels(meta.models);
    setForm((current) => ({
      ...current,
      providerApiKeys: {
        ...(current.providerApiKeys || {}),
        [current.provider]: current.apiKey || ""
      },
      provider: providerId,
      model: meta.defaultModel,
      baseUrl: meta.defaultBaseUrl ?? "",
      apiKey: current.providerApiKeys?.[providerId] || ""
    }));
  }

  async function refreshModels() {
    if (!window.ocDesktop) return;
    setLoadingModels(true);
    const response = await window.ocDesktop.listarModelosProvider(form);
    if (response.ok && response.models.length > 0) {
      setModels(response.models);
      setValidation({ ok: true, title: "Modelos atualizados", message: response.message, provider: form.provider, model: form.model } as ProviderValidationResult);
    } else {
      setValidation({ ok: false, title: "Falha ao carregar modelos", message: response.message, provider: form.provider, model: form.model } as ProviderValidationResult);
    }
    setLoadingModels(false);
  }

  async function validateApi() {
    if (!window.ocDesktop) return;
    setValidating(true);
    const result = await window.ocDesktop.validarProvider(form);
    setValidation(result);
    if (result.models?.length) setModels(result.models);
    if (!result.ok && result.suggestedModel && form.autoFallbackModel) {
      setForm((current) => ({ ...current, model: result.suggestedModel || current.model }));
    }
    setValidating(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const providerApiKeys = {
      ...(form.providerApiKeys || {}),
      [form.provider]: form.apiKey || ""
    };
    await onSave({ ...form, providerApiKeys, apiKey: providerApiKeys[form.provider] || "" });
    setSaved(true);
  }

  return (
    <section className="h-full overflow-auto px-8 py-7">
      <form onSubmit={submit} className="mx-auto max-w-5xl space-y-6">
        <div>
          <div className="flex items-center gap-2 text-xl font-semibold text-zinc-100">
            <SlidersHorizontal size={21} /> Configurações
          </div>
          <p className="mt-2 text-sm text-zinc-500">
            Configure provider, modelo, permissões e reinicialização automática do OpenClaude.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-soft">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-zinc-200">
              <ServerCog size={17} /> Provider e modelo
            </div>

            <label className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Provedor</label>
            <select
              value={form.provider}
              onChange={(event) => changeProvider(event.target.value as ProviderId)}
              className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
            >
              {PROVIDERS.map((provider) => (
                <option key={provider.id} value={provider.id}>{provider.label}</option>
              ))}
            </select>
            <p className="mt-2 text-xs text-zinc-500">{providerMeta.hint}</p>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div>
                <label className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Modelo compatível</label>
                <select
                  value={form.model}
                  onChange={(event) => update("model", event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
                >
                  {modelOptions.map((model) => (
                    <option key={model.id} value={model.id}>{model.label}{model.free ? " · free" : ""}</option>
                  ))}
                </select>
                <input
                  value={form.model}
                  onChange={(event) => update("model", event.target.value)}
                  placeholder="ou digite um model id manualmente"
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-xs text-zinc-300 outline-none focus:border-orange-400/40"
                />
              </div>
              <div>
                <label className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Base URL</label>
                <input
                  value={form.baseUrl || ""}
                  onChange={(event) => update("baseUrl", event.target.value)}
                  placeholder={providerMeta.defaultBaseUrl || "opcional"}
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
                />
                <Button type="button" variant="secondary" className="mt-2 w-full" onClick={refreshModels} disabled={loadingModels}>
                  <RefreshCw size={15} /> {loadingModels ? "Atualizando..." : "Atualizar modelos"}
                </Button>
              </div>
            </div>

            <div className="mt-5">
              <label className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">
                <KeyRound size={14} /> API key / token
              </label>
              <input
                value={form.apiKey || ""}
                onChange={(event) => update("apiKey", event.target.value)}
                type="password"
                placeholder={form.provider === "ollama" || form.provider === "lmstudio" ? "opcional para servidor local" : "cole sua chave aqui"}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
              />
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button type="button" onClick={validateApi} disabled={validating}>
                <CheckCircle2 size={16} /> {validating ? "Validando..." : "Validar API key/modelo"}
              </Button>
              {validation && (
                <div className={`flex-1 rounded-2xl border px-4 py-3 text-sm ${validation.ok ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-100" : "border-red-400/25 bg-red-500/10 text-red-100"}`}>
                  <div className="flex items-center gap-2 font-medium">
                    {validation.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    {validation.title}
                  </div>
                  <div className="mt-1 text-xs leading-5 opacity-85">{validation.message}</div>
                  {validation.suggestion && <div className="mt-1 text-xs leading-5 opacity-85">{validation.suggestion}</div>}
                  {validation.suggestedModel && <div className="mt-1 text-xs">Fallback sugerido: <code>{validation.suggestedModel}</code></div>}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-soft">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-zinc-200">
              <ShieldCheck size={17} /> Permissões e proteção
            </div>

            <label className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Modo de permissão</label>
            <select
              value={form.permissionMode}
              onChange={(event) => update("permissionMode", event.target.value as PermissionMode)}
              className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
            >
              <option value="perguntar">Perguntar antes de executar</option>
              <option value="negar">Negar automaticamente</option>
              <option value="permitir">Permitir automaticamente</option>
            </select>

            <div className="mt-5 rounded-2xl border border-emerald-400/15 bg-emerald-400/5 px-4 py-3 text-sm leading-6 text-emerald-100">
              O runtime é iniciado sob demanda ao enviar uma mensagem. As configurações salvas serão usadas na próxima inicialização do provider. A validação da API key/modelo é feita apenas pelo botão manual.
            </div>

            <label className="mt-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
              <input type="checkbox" checked={form.autoFallbackModel} onChange={(event) => update("autoFallbackModel", event.target.checked)} className="h-4 w-4 accent-orange-400" />
              Aplicar fallback automático de modelo quando o provider recusar o modelo
            </label>

            <label className="mt-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
              <input type="checkbox" checked={form.killPortOnStop} onChange={(event) => update("killPortOnStop", event.target.checked)} className="h-4 w-4 accent-orange-400" />
              Ao parar, finalizar também processos presos na porta gRPC
            </label>

            <div className="mt-5">
              <label className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">Firecrawl API key</label>
              <input
                value={form.firecrawlApiKey || ""}
                onChange={(event) => update("firecrawlApiKey", event.target.value)}
                type="password"
                placeholder="opcional para WebSearch/WebFetch"
                className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
              />
            </div>

            <label className="mt-5 flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
              <input type="checkbox" checked={form.syncEnvFile} onChange={(event) => update("syncEnvFile", event.target.checked)} className="h-4 w-4 accent-orange-400" />
              Criar .env.zeta-ai-desktop de referência na pasta do OpenClaude
            </label>

            <label className="mt-3 flex items-start gap-3 rounded-2xl border border-yellow-400/20 bg-yellow-400/5 px-4 py-3 text-sm text-zinc-300">
              <input type="checkbox" checked={form.sendModelOverGrpc} onChange={(event) => update("sendModelOverGrpc", event.target.checked)} className="mt-1 h-4 w-4 accent-orange-400" />
              <span>
                <span className="block font-medium text-yellow-100">Enviar modelo também pelo gRPC</span>
                <span className="mt-1 block text-xs leading-5 text-zinc-500">
                  Avançado. Deixe desligado por padrão. O modelo já é aplicado via variáveis de ambiente ao iniciar o OpenClaude.
                </span>
              </span>
            </label>
          </div>
        </div>

        {/* ── Chaves de API por provider (para o Orquestrador) ── */}
        <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-soft">
          <button
            type="button"
            onClick={() => setShowProviderKeys((v) => !v)}
            className="flex w-full items-center justify-between text-sm font-semibold text-zinc-200"
          >
            <span className="flex items-center gap-2">
              <KeyRound size={17} /> Chaves de API por provider
              <span className="ml-1 rounded-full border border-orange-400/30 bg-orange-400/10 px-2 py-0.5 text-xs font-normal text-orange-300">
                Orquestrador
              </span>
            </span>
            {showProviderKeys ? <ChevronDown size={16} className="text-zinc-500" /> : <ChevronRight size={16} className="text-zinc-500" />}
          </button>

          {showProviderKeys && (
            <>
              <p className="mt-3 text-xs leading-5 text-zinc-500">
                Configure chaves para providers usados no Orquestrador independentemente do provider principal.
                A chave do provider principal acima já é salva aqui automaticamente.
              </p>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {([
                  { id: "anthropic"     as ProviderId, label: "Anthropic (Claude)",  placeholder: "sk-ant-..." },
                  { id: "gemini"        as ProviderId, label: "Gemini",              placeholder: "AIza..." },
                  { id: "openai"        as ProviderId, label: "OpenAI",             placeholder: "sk-..." },
                  { id: "deepseek"      as ProviderId, label: "DeepSeek",           placeholder: "sk-..." },
                  { id: "openrouter"    as ProviderId, label: "OpenRouter",         placeholder: "sk-or-..." },
                  { id: "github-models" as ProviderId, label: "GitHub Models",      placeholder: "ghp_..." },
                  { id: "xai"           as ProviderId, label: "xAI (Grok)",         placeholder: "xai-..." },
                  { id: "venice"        as ProviderId, label: "Venice",             placeholder: "..." },
                  { id: "xiaomi-mimo"   as ProviderId, label: "Xiaomi MiMo",        placeholder: "..." },
                  { id: "groq"          as ProviderId, label: "Groq",               placeholder: "gsk_..." },
                ] as Array<{ id: ProviderId; label: string; placeholder: string }>).map(({ id, label, placeholder }) => (
                  <div key={id}>
                    <label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.15em] text-zinc-500">
                      {label}
                      {id === form.provider && (
                        <span className="rounded bg-orange-400/15 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-orange-300">
                          principal
                        </span>
                      )}
                    </label>
                    <input
                      value={form.providerApiKeys?.[id] || (id === form.provider ? form.apiKey || "" : "")}
                      onChange={(event) => updateProviderKey(id, event.target.value)}
                      type="password"
                      placeholder={placeholder}
                      className="mt-2 w-full rounded-2xl border border-white/10 bg-[#070a11] px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-soft">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-zinc-200">
            <ListChecks size={17} /> Funções disponíveis pela GUI
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {FEATURES.map((feature) => (
              <div key={feature} className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
                {feature}
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-3xl border border-white/10 bg-[#0b1019] p-4">
          <div className="text-sm text-zinc-400">
            {saved ? <span className="text-emerald-300">Configurações salvas.</span> : "Ao salvar, provider, modelo e credenciais serão aplicados na próxima inicialização do runtime."}
          </div>
          <Button type="submit"><Save size={16} /> Salvar configurações</Button>
        </div>
      </form>
    </section>
  );
}
