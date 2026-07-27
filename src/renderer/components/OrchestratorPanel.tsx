import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  DollarSign,
  FileCode2,
  FileText,
  GitBranch,
  PauseCircle,
  Plus,
  Play,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Square,
  Trash2,
  Users
} from "lucide-react";
import { Button } from "./Button";
import { RunTimeline } from "./RunTimeline";
import { TaskBoard } from "./TaskBoard";

type OrchestratorTaskType =
  | "planning"
  | "backend"
  | "frontend"
  | "fullstack"
  | "debugging"
  | "security"
  | "qa"
  | "review"
  | "documentation";

type OrchestratorPriority = "low" | "medium" | "high" | "critical";
type TaskTypeInput = OrchestratorTaskType | "auto";
type PriorityInput = OrchestratorPriority | "auto";
type OrchestratorTaskStatus = "draft" | "queued" | "running" | "waiting_permission" | "blocked" | "failed" | "completed" | "reviewing" | "cancelled";
type ProviderId =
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
type OrchestratorRole = "ceo" | "cto" | "senior" | "fullstack" | "pleno" | "qa" | "security" | "reviewer";

type OrchestratorTask = {
  id: string;
  parentTaskId?: string;
  projectPath: string;
  title: string;
  objective: string;
  taskType: OrchestratorTaskType;
  role: OrchestratorRole;
  provider?: string;
  model?: string;
  status: OrchestratorTaskStatus;
  priority: OrchestratorPriority;
  allowedFiles: string[];
  blockedFiles: string[];
  dependencies: string[];
  failedAttempts: number;
  acceptanceCriteria?: string[];
  premiumEscalatedReason?: string;
  createdAt: string;
  updatedAt: string;
};

type OrchestratorRun = {
  id: string;
  taskId: string;
  provider: string;
  model: string;
  status: string;
  startedAt: string;
  finishedAt?: string;
  errorMessage?: string;
};

type TaskDetails = {
  task: OrchestratorTask;
  runs: OrchestratorRun[];
  messages: Array<{ id: string; runId?: string; role: string; content: string; createdAt: string }>;
  toolEvents: Array<{ id: string; runId?: string; toolName: string; status: string; title: string; summary?: string; details?: string; createdAt: string; completedAt?: string; kind?: string }>;
};

type IpcResult<T> = { ok: true; message: string; data: T } | { ok: false; message: string };

type MissionPlanDraft = {
  planId: string;
  approved: boolean;
  ceoDecision: {
    objetivo: string;
    escopo: string;
    prioridade: OrchestratorPriority;
    riscos_de_negocio: string[];
    encaminhar_para_cto: boolean;
  };
  ctoPlan: {
    benchmarkRequired: boolean;
    tasks: OrchestratorTask[];
    technicalRisks: string[];
    acceptanceCriteria: string[];
    selectedModels: Array<{ role: string; taskType: string; provider: string; model: string; reason: string }>;
  };
  benchmark?: {
    required: boolean;
    prompt: string;
    candidates: Array<{ provider: string; model: string; label: string; reason?: string }>;
    bestExisting?: { provider: string; model: string; score: number };
  };
};

type FinalReport = {
  mission: string;
  status: "completed" | "partial" | "failed";
  ctoSummary: string;
  modelsUsed: Array<{ provider: string; model: string; role: string }>;
  benchmarkUsed: boolean;
  premiumUsed: boolean;
  premiumReason?: string;
  executedTasks: string[];
  changedFiles: string[];
  testsRun: string[];
  failuresFound: string[];
  residualRisks: string[];
  nextSteps: string[];
};

type ExecutePlanResult = {
  ok: boolean;
  planId: string;
  results: Array<{ ok: boolean; taskId: string; runId?: string; message: string }>;
  finalReport: FinalReport;
};

type ModelUsageSummary = {
  provider: string;
  model: string;
  runs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costEstimate?: number;
  costEstimated: boolean;
  premium: boolean;
};

type ModelUsageDashboard = {
  totals: {
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costEstimate?: number;
    costEstimated: boolean;
    premiumRuns: number;
  };
  byModel: ModelUsageSummary[];
  premium: Array<{
    runId: string;
    taskTitle: string;
    provider: string;
    model: string;
    premiumReason?: string;
    promptTokens: number;
    completionTokens: number;
    costEstimate?: number;
  }>;
  limits: { configured: boolean; daily?: number; monthly?: number };
};

type BenchmarkDashboard = {
  project?: { id: string; path: string; name: string } | null;
  ranking: Array<{
    provider: string;
    model: string;
    taskType: string;
    score: number;
    strengths?: string[];
    weaknesses?: string[];
    createdAt?: string;
  }>;
};

type OrchestratorPanelProps = {
  workspacePath?: string;
};

type AgentModelPreference = {
  id: string;
  provider: ProviderId;
  model: string;
};

type ModelOption = {
  id: string;
  label: string;
  free?: boolean;
};

type ProviderModelCache = Partial<Record<ProviderId, ModelOption[]>>;

const TASK_TYPE_OPTIONS: Array<{ value: TaskTypeInput; label: string }> = [
  { value: "auto", label: "Automatico" },
  { value: "backend", label: "Backend" },
  { value: "frontend", label: "Frontend" },
  { value: "fullstack", label: "Fullstack" },
  { value: "debugging", label: "Debugging" },
  { value: "security", label: "Security" },
  { value: "qa", label: "QA" },
  { value: "documentation", label: "Docs" }
];

const PRIORITY_OPTIONS: Array<{ value: PriorityInput; label: string }> = [
  { value: "auto", label: "Automatico" },
  { value: "medium", label: "Media manual" },
  { value: "high", label: "Alta" },
  { value: "critical", label: "Critica" },
  { value: "low", label: "Baixa" }
];

const PROVIDER_OPTIONS: Array<{ id: ProviderId; label: string; defaultModel: string; models: ModelOption[] }> = [
  { id: "anthropic", label: "Anthropic (Claude)", defaultModel: "claude-sonnet-4-6", models: [
    { id: "claude-sonnet-4-6",          label: "Claude Sonnet 4.6" },
    { id: "claude-opus-4-7",            label: "Claude Opus 4.7" },
    { id: "claude-opus-4-6",            label: "Claude Opus 4.6" },
    { id: "claude-haiku-4-5-20251001",  label: "Claude Haiku 4.5" },
    { id: "claude-sonnet-4-5",          label: "Claude Sonnet 4.5" },
    { id: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet (legacy)" },
    { id: "claude-3-5-haiku-20241022",  label: "Claude 3.5 Haiku (legacy)" }
  ] },
  { id: "gemini", label: "Gemini", defaultModel: "gemini-3-flash-preview", models: [
    { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }
  ] },
  { id: "openai", label: "OpenAI", defaultModel: "gpt-4o-mini", models: [
    { id: "gpt-5.4", label: "GPT-5.4" },
    { id: "gpt-5-mini", label: "GPT-5 Mini" },
    { id: "gpt-4o", label: "GPT-4o" },
    { id: "gpt-4o-mini", label: "GPT-4o Mini" }
  ] },
  { id: "deepseek", label: "DeepSeek", defaultModel: "deepseek-chat", models: [
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
    { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash" },
    { id: "deepseek-chat", label: "DeepSeek Chat" },
    { id: "deepseek-reasoner", label: "DeepSeek Reasoner" }
  ] },
  { id: "openrouter", label: "OpenRouter", defaultModel: "openrouter/free", models: [
    { id: "openrouter/free", label: "OpenRouter Free Router", free: true },
    { id: "nvidia/nemotron-3-super-120b-a12b:free", label: "NVIDIA Nemotron 3 Super 120B", free: true },
    { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B", free: true },
    { id: "google/gemini-2.0-flash-exp:free", label: "Gemini 2.0 Flash Exp", free: true },
    { id: "mistralai/mistral-7b-instruct:free", label: "Mistral 7B", free: true },
    { id: "openai/gpt-4o-mini", label: "OpenAI GPT-4o Mini" },
    { id: "anthropic/claude-3.5-haiku", label: "Claude 3.5 Haiku" }
  ] },
  { id: "ollama", label: "Ollama", defaultModel: "qwen2.5-coder:7b", models: [
    { id: "qwen2.5-coder:7b", label: "Qwen2.5 Coder 7B" },
    { id: "qwen2.5-coder:14b", label: "Qwen2.5 Coder 14B" },
    { id: "qwen3-coder:30b", label: "Qwen3 Coder 30B" },
    { id: "deepseek-coder-v2:16b", label: "DeepSeek Coder V2 16B" }
  ] },
  { id: "lmstudio", label: "LM Studio", defaultModel: "local-model", models: [{ id: "local-model", label: "Modelo local carregado" }] },
  { id: "github-models", label: "GitHub Models", defaultModel: "gpt-4o-mini", models: [{ id: "gpt-4o-mini", label: "GPT-4o Mini" }, { id: "gpt-4o", label: "GPT-4o" }] },
  { id: "codex", label: "Codex", defaultModel: "codex", models: [{ id: "codex", label: "Codex" }] },
  { id: "custom-openai", label: "OpenAI custom", defaultModel: "modelo-personalizado", models: [{ id: "modelo-personalizado", label: "Modelo personalizado" }] },
  { id: "xai", label: "xAI (Grok)", defaultModel: "grok-4.3", models: [
    { id: "grok-4.3", label: "Grok 4.3" },
    { id: "grok-4", label: "Grok 4" },
    { id: "grok-3", label: "Grok 3" }
  ] },
  { id: "venice", label: "Venice", defaultModel: "venice-uncensored", models: [
    { id: "venice-uncensored", label: "Venice Uncensored" }
  ] },
  { id: "xiaomi-mimo", label: "Xiaomi MiMo", defaultModel: "mimo-v2.5-pro", models: [
    { id: "mimo-v2.5-pro",   label: "MiMo V2.5 Pro" },
    { id: "mimo-v2-pro",     label: "MiMo V2 Pro" },
    { id: "mimo-v2.5",       label: "MiMo V2.5" },
    { id: "mimo-v2-omni",    label: "MiMo V2 Omni" },
    { id: "mimo-v2-flash",   label: "MiMo V2 Flash" }
  ] },
  { id: "groq", label: "Groq", defaultModel: "llama-3.3-70b-versatile", models: [
    { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile" },
    { id: "llama-3.1-8b-instant",    label: "Llama 3.1 8B Instant" },
    { id: "mixtral-8x7b-32768",      label: "Mixtral 8x7B" },
    { id: "gemma2-9b-it",           label: "Gemma 2 9B" }
  ] }
];

function isOk(result: OrchestratorIpcResult<unknown>): result is { ok: true; message: string; data: unknown } {
  return result.ok;
}

function formatTokens(value: number) {
  return new Intl.NumberFormat("pt-BR").format(value);
}

function formatCost(value?: number) {
  if (typeof value !== "number") return "Nao estimado";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(value);
}

function statusClass(status: string) {
  if (status === "completed") return "border-emerald-400/20 bg-emerald-500/10 text-emerald-200";
  if (status === "failed" || status === "blocked" || status === "cancelled") return "border-red-400/25 bg-red-500/10 text-red-200";
  if (status === "running" || status === "queued" || status === "waiting_permission") return "border-orange-400/25 bg-orange-500/10 text-orange-100";
  return "border-white/10 bg-white/[0.04] text-zinc-300";
}

function splitLines(value: string) {
  return value
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function joinList(values?: string[]) {
  return values?.length ? values.join(", ") : "nao informado";
}

function providerMeta(provider: ProviderId) {
  return PROVIDER_OPTIONS.find((item) => item.id === provider) || PROVIDER_OPTIONS[0];
}

function isProviderId(value: string): value is ProviderId {
  return PROVIDER_OPTIONS.some((item) => item.id === value);
}

function defaultModel(provider: ProviderId) {
  return providerMeta(provider).defaultModel;
}

function createDefaultAgentModels(provider: ProviderId, model: string): AgentModelPreference[] {
  const defaults = [
    { provider, model: model || defaultModel(provider) },
    { provider: "openrouter" as ProviderId, model: "openrouter/free" },
    { provider: "deepseek" as ProviderId, model: "deepseek-chat" }
  ];
  return defaults.map((item, index) => ({ id: `available-${index}`, provider: item.provider, model: item.model }));
}

function normalizeAgentModels(values: AgentModelPreference[]) {
  return values
    .map((item) => ({
      provider: item.provider,
      model: item.model.trim()
    }))
    .filter((item) => item.provider && item.model);
}

function savedAgentModel(value: { provider?: string; model?: string } | undefined, id: string): AgentModelPreference | null {
  const provider = String(value?.provider || "");
  const model = String(value?.model || "").trim();
  if (!isProviderId(provider) || !model) return null;
  return { id, provider, model };
}

function savedAgentModels(values?: Array<{ provider?: string; model?: string }>) {
  if (!Array.isArray(values)) return [];
  return values
    .map((item, index) => savedAgentModel(item, `available-${index}`))
    .filter(Boolean) as AgentModelPreference[];
}

function modelLabel(task?: Pick<OrchestratorTask, "provider" | "model" | "role"> | null) {
  if (!task) return "sem modelo";
  return `${task.role}${task.provider || task.model ? ` / ${task.provider || "provider"} / ${task.model || "modelo"}` : ""}`;
}

function StatCard({ icon, label, value }: { icon: JSX.Element; label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#15171c]/75 p-4">
      <div className="flex items-center gap-2 text-xs text-zinc-500">{icon}{label}</div>
      <div className="mt-2 text-2xl font-semibold text-zinc-100">{value}</div>
    </div>
  );
}

function AgentModelRow({
  value,
  onChange,
  onRemove,
  getModelsForProvider,
  onRefreshModels,
  loadingModels
}: {
  value: AgentModelPreference;
  onChange: (next: AgentModelPreference) => void;
  onRemove?: () => void;
  getModelsForProvider?: (provider: ProviderId) => ModelOption[];
  onRefreshModels?: (provider: ProviderId) => void;
  loadingModels?: boolean;
}) {
  const models = getModelsForProvider?.(value.provider) || providerMeta(value.provider).models;
  const [customModel, setCustomModel] = useState("");
  const [showCustomInput, setShowCustomInput] = useState(false);
  const isCustomSelected = value.model === "__custom__";

  function changeProvider(provider: ProviderId) {
    const providerModels = getModelsForProvider?.(provider) || providerMeta(provider).models;
    setShowCustomInput(false);
    setCustomModel("");
    onChange({ ...value, provider, model: providerModels[0]?.id || defaultModel(provider) });
  }

  function changeModel(model: string) {
    if (model === "__custom__") {
      setShowCustomInput(true);
      onChange({ ...value, model: customModel || "" });
    } else {
      setShowCustomInput(false);
      setCustomModel("");
      onChange({ ...value, model });
    }
  }

  function applyCustomModel() {
    const trimmed = customModel.trim();
    if (trimmed) {
      onChange({ ...value, model: trimmed });
    } else {
      setShowCustomInput(false);
      onChange({ ...value, model: models[0]?.id || defaultModel(value.provider) });
    }
  }

  return (
    <div className="grid gap-2 rounded-2xl border border-white/[0.08] bg-black/20 p-3 sm:grid-cols-[minmax(110px,1fr)_minmax(160px,1.4fr)_32px_32px]">
      <select
        value={value.provider}
        onChange={(event) => changeProvider(event.target.value as ProviderId)}
        className="h-9 rounded-xl border border-white/10 bg-[#101216] px-2 text-xs text-zinc-100 outline-none"
      >
        {PROVIDER_OPTIONS.map((provider) => (
          <option key={provider.id} value={provider.id}>{provider.label}</option>
        ))}
      </select>
      <div>
        {showCustomInput ? (
          <div className="flex gap-1">
            <input
              value={customModel}
              onChange={(event) => setCustomModel(event.target.value)}
              onBlur={applyCustomModel}
              onKeyDown={(event) => { if (event.key === "Enter") applyCustomModel(); }}
              className="h-9 flex-1 rounded-xl border border-orange-400/40 bg-[#101216] px-2 text-xs text-zinc-100 outline-none"
              placeholder="Digite o modelo..."
              autoFocus
            />
            <button
              type="button"
              onClick={() => { setShowCustomInput(false); onChange({ ...value, model: models[0]?.id || defaultModel(value.provider) }); }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
              title="Cancelar"
            >
              <Square size={12} />
            </button>
          </div>
        ) : (
          <select
            value={isCustomSelected ? "__custom__" : value.model}
            onChange={(event) => changeModel(event.target.value)}
            className="h-9 w-full rounded-xl border border-white/10 bg-[#101216] px-2 text-xs text-zinc-100 outline-none"
          >
            {models.map((model) => (
              <option key={model.id} value={model.id}>{model.label || model.id}</option>
            ))}
            <option value="__custom__">✏️ Outro (digitar)...</option>
          </select>
        )}
      </div>
      <button
        type="button"
        onClick={() => onRefreshModels?.(value.provider)}
        disabled={!onRefreshModels || loadingModels}
        title="Atualizar modelos do provider"
        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition hover:border-orange-400/30 hover:text-orange-200 disabled:opacity-30"
      >
        <RefreshCw size={14} className={loadingModels ? "animate-spin" : ""} />
      </button>
      <button
        type="button"
        onClick={onRemove}
        disabled={!onRemove}
        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition hover:border-red-400/30 hover:text-red-200 disabled:opacity-30"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function UsageDashboard({ usage }: { usage: ModelUsageDashboard | null }) {
  const models = usage?.byModel || [];
  const premium = usage?.premium || [];

  return (
    <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
          <DollarSign size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Custo e uso</h2>
          <div className="text-xs text-zinc-500">Tokens por modelo e uso premium</div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={<Activity size={15} />} label="Runs" value={usage?.totals.runs || 0} />
        <StatCard icon={<BarChart3 size={15} />} label="Tokens" value={formatTokens(usage?.totals.totalTokens || 0)} />
        <StatCard icon={<DollarSign size={15} />} label="Custo" value={formatCost(usage?.totals.costEstimate)} />
      </div>

      <div className="mt-4 space-y-2">
        {models.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-zinc-500">Nenhum uso registrado.</div>
        ) : models.map((item) => (
          <div key={`${item.provider}:${item.model}`} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-zinc-100">{item.provider} / {item.model}</span>
              {item.premium && <span className="rounded-full border border-red-400/25 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200">premium</span>}
            </div>
            <div className="mt-1 text-xs text-zinc-500">{item.runs} run(s) / {formatTokens(item.totalTokens)} tokens / {formatCost(item.costEstimate)}</div>
          </div>
        ))}
      </div>

      {premium.length > 0 && (
        <div className="mt-4 space-y-2">
          {premium.slice(0, 3).map((item) => (
            <div key={item.runId} className="rounded-2xl border border-red-400/15 bg-red-500/5 p-3 text-xs text-red-100">
              <div className="font-medium">{item.taskTitle}</div>
              <div className="mt-1 text-red-200/70">{item.provider} / {item.model} / motivo: {item.premiumReason || "nao informado"}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BenchmarkPanel({ draft, dashboard }: { draft: MissionPlanDraft | null; dashboard: BenchmarkDashboard | null }) {
  const candidates = draft?.benchmark?.candidates || [];
  const ranking = dashboard?.ranking || [];

  return (
    <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
          <BarChart3 size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Benchmark</h2>
          <div className="text-xs text-zinc-500">{draft?.benchmark?.required ? "benchmark necessario" : "ranking salvo ou plano ainda nao criado"}</div>
        </div>
      </div>

      {draft?.benchmark?.bestExisting && (
        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm text-emerald-100">
          Melhor salvo: {draft.benchmark.bestExisting.provider} / {draft.benchmark.bestExisting.model} / score {draft.benchmark.bestExisting.score}
        </div>
      )}

      {candidates.length > 0 && (
        <div className="mt-3 space-y-2">
          {candidates.map((item) => (
            <div key={`${item.provider}:${item.model}`} className="rounded-2xl border border-white/[0.08] bg-black/20 p-3 text-sm text-zinc-300">
              <div className="font-medium text-zinc-100">{item.label || item.model}</div>
              <div className="mt-1 text-xs text-zinc-500">{item.provider} / {item.model}</div>
            </div>
          ))}
        </div>
      )}

      {ranking.length > 0 && (
        <div className="mt-3 space-y-2">
          {ranking.slice(0, 5).map((item) => (
            <div key={`${item.provider}:${item.model}:${item.taskType}`} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 text-xs text-zinc-400">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-100">{item.provider} / {item.model}</span>
                <span className="rounded-full border border-white/10 px-2 py-0.5 text-zinc-300">score {item.score}</span>
              </div>
              <div className="mt-1">{item.taskType}</div>
            </div>
          ))}
        </div>
      )}

      {candidates.length === 0 && ranking.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-zinc-500">Nenhum benchmark registrado.</div>
      )}
    </div>
  );
}

function PlanPanel({ draft, currentPlanId }: { draft: MissionPlanDraft | null; currentPlanId: string }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
          <Shield size={19} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Plano do CTO</h2>
          <div className="text-xs text-zinc-500">{currentPlanId || "sem plano ativo"}</div>
        </div>
      </div>

      {!draft ? (
        <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm text-zinc-500">Crie uma missao para gerar o plano.</div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-2xl border border-white/10 bg-black/20 p-3 text-sm text-zinc-300">
            <div className="font-medium text-zinc-100">{draft.ceoDecision.objetivo}</div>
            <div className="mt-2 text-xs leading-5 text-zinc-500">Escopo: {draft.ceoDecision.escopo}</div>
            <div className="mt-1 text-xs leading-5 text-zinc-500">Riscos: {joinList(draft.ceoDecision.riscos_de_negocio)}</div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {draft.ctoPlan.tasks.map((task) => (
              <div key={task.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
                <div className="truncate text-sm font-medium text-zinc-100">{task.title}</div>
                <div className="mt-1 text-xs text-zinc-500">{modelLabel(task)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {draft.ctoPlan.selectedModels.map((item) => (
              <div key={`${item.role}-${item.taskType}`} className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2 text-xs text-zinc-400">
                <span className="font-medium text-zinc-200">{item.role}</span> / {item.provider} / {item.model}
                <div className="mt-1 text-zinc-600">{item.reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FinalReportPanel({ report }: { report: FinalReport | null }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
          <ClipboardCheck size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Relatorio final</h2>
          <div className="text-xs text-zinc-500">{report ? report.status : "aguardando execucao"}</div>
        </div>
      </div>

      {!report ? (
        <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-zinc-500">Execute um plano aprovado para gerar o relatorio.</div>
      ) : (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-3 text-sm ${statusClass(report.status === "completed" ? "completed" : "failed")}`}>
            {report.ctoSummary}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-black/20 p-3 text-xs text-zinc-500">
              <div className="text-zinc-300">Modelos</div>
              <div className="mt-1">{report.modelsUsed.map((item) => `${item.role}: ${item.provider}/${item.model}`).join(" | ") || "nenhum"}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/20 p-3 text-xs text-zinc-500">
              <div className="text-zinc-300">Premium</div>
              <div className="mt-1">{report.premiumUsed ? report.premiumReason || "usado" : "nao usado"}</div>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-3 text-xs leading-5 text-zinc-500">
            <div>Arquivos: {joinList(report.changedFiles)}</div>
            <div>Testes: {joinList(report.testsRun)}</div>
            <div>Falhas: {joinList(report.failuresFound)}</div>
            <div>Risco residual: {joinList(report.residualRisks)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

export function OrchestratorPanel({ workspacePath }: OrchestratorPanelProps) {
  const [mission, setMission] = useState("");
  const [projectPathInput, setProjectPathInput] = useState(workspacePath || "");
  const [taskType, setTaskType] = useState<TaskTypeInput>("auto");
  const [priority, setPriority] = useState<PriorityInput>("auto");
  const [stackText, setStackText] = useState("");
  const [knownFilesText, setKnownFilesText] = useState("");
  const [allowedFilesText, setAllowedFilesText] = useState("");
  const [blockedFilesText, setBlockedFilesText] = useState("node_modules\ndist\nrelease\n.git");
  const [acceptanceText, setAcceptanceText] = useState("");
  // Valores iniciais seguros — o useEffect de loadSettings os substitui
  // pelo provider/model real configurado pelo usuário logo após o mount.
  const [ceoAgent, setCeoAgent] = useState<AgentModelPreference>({
    id: "ceo",
    provider: "gemini",
    model: "gemini-2.5-flash"
  });
  const [ctoAgent, setCtoAgent] = useState<AgentModelPreference>({
    id: "cto",
    provider: "gemini",
    model: "gemini-2.5-flash"
  });
  const [agentModels, setAgentModels] = useState<AgentModelPreference[]>(() => createDefaultAgentModels("openai", "gpt-4o-mini"));
  const [tasks, setTasks] = useState<OrchestratorTask[]>([]);
  const [draft, setDraft] = useState<MissionPlanDraft | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [usage, setUsage] = useState<ModelUsageDashboard | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkDashboard | null>(null);
  const [finalReport, setFinalReport] = useState<FinalReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executingTaskId, setExecutingTaskId] = useState("");
  const [message, setMessage] = useState("");
  const [providerModelCache, setProviderModelCache] = useState<ProviderModelCache>({});
  const [loadingProviderModels, setLoadingProviderModels] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [modelListMessage, setModelListMessage] = useState("");
  const [modelPreferencesLoaded, setModelPreferencesLoaded] = useState(false);

  const currentPlanId = draft?.planId || tasks.find((task) => task.taskType === "planning" && task.role === "cto" && task.status !== "completed")?.id || "";
  const selectedTask = useMemo(() => tasks.find((task) => task.id === selectedTaskId) || null, [selectedTaskId, tasks]);
  const activeTask = useMemo(
    () => tasks.find((task) => ["running", "queued", "waiting_permission", "reviewing"].includes(task.status)) || selectedTask,
    [selectedTask, tasks]
  );
  const runningCount = tasks.filter((task) => ["running", "queued", "waiting_permission", "reviewing"].includes(task.status)).length;
  const completedCount = tasks.filter((task) => task.status === "completed").length;
  const failedCount = tasks.filter((task) => ["failed", "blocked", "cancelled"].includes(task.status)).length;
  const projectPath = projectPathInput.trim() || workspacePath || "";

  function getModelsForProvider(provider: ProviderId) {
    return providerModelCache[provider]?.length ? providerModelCache[provider] : providerMeta(provider).models;
  }

  useEffect(() => {
    setProjectPathInput((current) => current || workspacePath || "");
  }, [workspacePath]);

  useEffect(() => {
    let cancelled = false;
    async function loadSettings() {
      if (!window.ocDesktop?.getSettings) {
        setModelPreferencesLoaded(true);
        return;
      }
      const settings = await window.ocDesktop.getSettings();
      if (cancelled) return;
      const provider = isProviderId(settings.provider) ? settings.provider : "openai";
      const model = settings.model || defaultModel(provider);
      const savedCeo = savedAgentModel(settings.orchestratorCeoAgent, "ceo");
      const savedCto = savedAgentModel(settings.orchestratorCtoAgent, "cto");
      const savedAgents = savedAgentModels(settings.orchestratorAgentModels);
      const nextCeo = savedCeo || { id: "ceo", provider, model };
      const nextCto = savedCto || { id: "cto", provider, model };
      setCeoAgent(nextCeo);
      setCtoAgent(nextCto);
      setAgentModels(savedAgents.length ? savedAgents : createDefaultAgentModels(provider, model));
      setModelPreferencesLoaded(true);
      void refreshProviderModels(nextCeo.provider, nextCeo.model);
      void refreshProviderModels(nextCto.provider, nextCto.model);
    }
    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!modelPreferencesLoaded || !window.ocDesktop?.saveSettings || !ceoAgent.model.trim()) return;
    void window.ocDesktop.saveSettings({
      orchestratorCeoAgent: {
        provider: ceoAgent.provider,
        model: ceoAgent.model.trim()
      },
      orchestratorCtoAgent: {
        provider: ctoAgent.provider,
        model: ctoAgent.model.trim()
      },
      orchestratorAgentModels: normalizeAgentModels(agentModels)
    });
  }, [modelPreferencesLoaded, ceoAgent, ctoAgent, agentModels]);

  async function loadTasks() {
    if (!window.ocDesktop?.listarTarefasOrquestrador) return;
    const result = await window.ocDesktop.listarTarefasOrquestrador();
    if (!isOk(result)) {
      setMessage(result.message);
      return;
    }
    setTasks(result.data as OrchestratorTask[]);
  }

  async function loadTaskDetails(taskId: string) {
    if (!window.ocDesktop?.carregarTarefaOrquestrador || !taskId) return;
    const result = await window.ocDesktop.carregarTarefaOrquestrador({ taskId });
    if (!isOk(result)) {
      setMessage(result.message);
      return;
    }
    setDetails(result.data as TaskDetails);
  }

  async function loadUsage() {
    if (!window.ocDesktop?.carregarUsoOrquestrador) return;
    const result = await window.ocDesktop.carregarUsoOrquestrador({ projectPath });
    if (isOk(result)) setUsage(result.data as ModelUsageDashboard);
  }

  async function loadBenchmark() {
    if (!window.ocDesktop?.listarBenchmarksOrquestrador || !projectPath) return;
    const result = await window.ocDesktop.listarBenchmarksOrquestrador({
      projectPath,
      ...(taskType !== "auto" ? { taskType } : {})
    });
    if (isOk(result)) setBenchmark(result.data as BenchmarkDashboard);
  }

  async function refreshAll() {
    await Promise.all([loadTasks(), loadUsage(), loadBenchmark()]);
    if (selectedTaskId) await loadTaskDetails(selectedTaskId);
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  useEffect(() => {
    void loadUsage();
    void loadBenchmark();
  }, [projectPath, taskType]);

  useEffect(() => {
    if (!selectedTaskId) {
      setDetails(null);
      return;
    }
    void loadTaskDetails(selectedTaskId);
  }, [selectedTaskId]);

  useEffect(() => {
    if (!executing) return;
    const timer = window.setInterval(() => {
      void refreshAll();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [executing, selectedTaskId, projectPath, taskType]);

  function updateAgentModel(id: string, next: AgentModelPreference) {
    setAgentModels((current) => current.map((item) => (item.id === id ? next : item)));
  }

  async function refreshProviderModels(provider: ProviderId, model?: string) {
    if (!window.ocDesktop?.listarModelosProvider) return;
    setLoadingProviderModels((current) => ({ ...current, [provider]: true }));
    setModelListMessage("");
    try {
      // Busca settings apenas para extrair providerApiKeys e baseUrl do provider alvo
      const settings = window.ocDesktop.getSettings ? await window.ocDesktop.getSettings() : ({} as any);
      const providerApiKeys = settings.providerApiKeys || {};
      // Resolve a chave na ordem: providerApiKeys[provider] → apiKey principal (se provider bater) → ""
      const apiKey =
        providerApiKeys[provider] ||
        (settings.provider === provider ? settings.apiKey || "" : "") ||
        "";
      const result = await window.ocDesktop.listarModelosProvider({
        provider,
        model: model || defaultModel(provider),
        apiKey,
        baseUrl: provider === "anthropic"     ? (settings.baseUrl || "https://api.anthropic.com")
          : provider === "gemini"             ? (settings.baseUrl || "https://generativelanguage.googleapis.com/v1beta")
          : provider === "deepseek"           ? "https://api.deepseek.com/v1"
          : provider === "openrouter"         ? "https://openrouter.ai/api/v1"
          : provider === "openai"             ? "https://api.openai.com/v1"
          : provider === "xai"                ? "https://api.x.ai/v1"
          : provider === "venice"             ? "https://api.venice.ai/api/v1"
          : provider === "xiaomi-mimo"        ? "https://api.xiaomimimo.com/v1"
          : provider === "groq"               ? "https://api.groq.com/openai/v1"
          : provider === "ollama"             ? "http://localhost:11434/v1"
          : provider === "lmstudio"           ? "http://localhost:1234/v1"
          : provider === "github-models"      ? "https://models.github.ai/inference"
          : settings.baseUrl || "",
      });
      if (!result.ok || result.models.length === 0) {
        setModelListMessage(result.message || `Nenhum modelo retornado para ${providerMeta(provider).label}. Verifique a API key do provider.`);
        return;
      }
      setProviderModelCache((current) => ({ ...current, [provider]: result.models }));
      setModelListMessage(`${result.models.length} modelo(s) carregado(s) de ${providerMeta(provider).label}.`);
    } catch (error) {
      setModelListMessage(error instanceof Error ? error.message : "Falha ao atualizar modelos do provider.");
    } finally {
      setLoadingProviderModels((current) => ({ ...current, [provider]: false }));
    }
  }

  function addAgentModel() {
    const models = getModelsForProvider(ceoAgent.provider);
    setAgentModels((current) => [
      ...current,
      {
        id: `available-${Date.now()}`,
        provider: ceoAgent.provider,
        model: models[0]?.id || ceoAgent.model || defaultModel(ceoAgent.provider)
      }
    ]);
  }

  function removeAgentModel(id: string) {
    setAgentModels((current) => current.filter((item) => item.id !== id));
  }

  async function createPlan() {
    if (!window.ocDesktop?.criarPlanoOrquestrador) return;
    const cleanMission = mission.trim();
    if (!cleanMission) {
      setMessage("Informe a missao.");
      return;
    }
    if (!projectPath) {
      setMessage("Selecione ou informe o projeto.");
      return;
    }

    setBusy(true);
    setMessage("");
    setFinalReport(null);
    try {
      const stack = splitLines(stackText);
      const knownFiles = splitLines(knownFilesText);
      const allowedFiles = splitLines(allowedFilesText);
      const blockedFiles = splitLines(blockedFilesText);
      const acceptanceCriteria = splitLines(acceptanceText);
      const payload = {
        mission: cleanMission,
        projectPath,
        ceoAgent: {
          role: "ceo",
          provider: ceoAgent.provider,
          model: ceoAgent.model.trim()
        },
        availableModels: normalizeAgentModels(agentModels)
      } as Parameters<NonNullable<typeof window.ocDesktop>["criarPlanoOrquestrador"]>[0];

      if (taskType !== "auto") payload.taskType = taskType;
      if (priority !== "auto") payload.priority = priority;
      if (stack.length > 0) payload.stack = stack;
      if (knownFiles.length > 0) payload.knownFiles = knownFiles;
      if (allowedFiles.length > 0) payload.allowedFiles = allowedFiles;
      if (blockedFiles.length > 0) payload.blockedFiles = blockedFiles;
      if (acceptanceCriteria.length > 0) payload.acceptanceCriteria = acceptanceCriteria;

      const result = await window.ocDesktop.criarPlanoOrquestrador(payload);
      if (!isOk(result)) {
        setMessage(result.message);
        return;
      }
      const draft = result.data as MissionPlanDraft;
      setDraft(draft);
      setSelectedTaskId(draft.planId);
      setMessage(result.message);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function approvePlan() {
    if (!window.ocDesktop?.aprovarPlanoOrquestrador || !currentPlanId) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await window.ocDesktop.aprovarPlanoOrquestrador({ planId: currentPlanId });
      setMessage(result.message);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function startPlan() {
    if (!window.ocDesktop?.iniciarTarefaOrquestrador || !currentPlanId) return;
    setExecuting(true);
    setMessage("Execucao iniciada.");
    try {
      const result = await window.ocDesktop.iniciarTarefaOrquestrador({ planId: currentPlanId });
      setMessage(result.message);
      if (isOk(result)) setFinalReport((result.data as ExecutePlanResult).finalReport);
      await refreshAll();
    } finally {
      setExecuting(false);
    }
  }

  async function cancelActiveTask() {
    if (!window.ocDesktop?.cancelarExecucaoOrquestrador || !activeTask?.id) return;
    setMessage("");
    const result = await window.ocDesktop.cancelarExecucaoOrquestrador({ taskId: activeTask.id });
    setMessage(result.message);
    await refreshAll();
  }

  async function clearTaskBoard() {
    if (!window.ocDesktop?.limparQuadroOrquestrador) return;
    const confirmed = window.confirm("Limpar tarefas/processos do quadro?\n\nTarefas em execucao, revisao ou aguardando permissao nao serao removidas.");
    if (!confirmed) return;
    setMessage("");
    const result = await window.ocDesktop.limparQuadroOrquestrador();
    setMessage(result.message);
    setSelectedTaskId("");
    setDetails(null);
    if (isOk(result) && result.data.deleted > 0) {
      setDraft(null);
      setFinalReport(null);
    }
    await refreshAll();
  }

  async function handleExecuteTask(taskId: string) {
    if (!window.ocDesktop?.executarTarefaUnicaOrquestrador) return;
    setBusy(true);
    setExecutingTaskId(taskId);
    setMessage("");
    try {
      const result = await window.ocDesktop.executarTarefaUnicaOrquestrador({ taskId });
      setMessage(result.message);
      await refreshAll();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao executar tarefa.");
    } finally {
      setBusy(false);
      setExecutingTaskId("");
    }
  }

  async function handleUpdateTaskModel(taskId: string, provider: string, model: string) {
    if (!window.ocDesktop?.atualizarModeloTarefaOrquestrador) return;
    if (!provider || !model) {
      setMessage("Provider e modelo são obrigatórios.");
      return;
    }
    const result = await window.ocDesktop.atualizarModeloTarefaOrquestrador({ taskId, provider, model });
    if (isOk(result)) {
      setMessage(`Tarefa atualizada: ${provider}/${model}`);
      await refreshAll();
    } else {
      setMessage(result.message);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-8">
      <div className="mx-auto grid max-w-7xl gap-5 xl:grid-cols-[minmax(380px,440px)_1fr]">
        <section className="space-y-5">
          <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
                <Bot size={20} />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-semibold text-zinc-100">Missao</h1>
                <div className="truncate text-xs text-zinc-500">{projectPath || "Projeto nao selecionado"}</div>
              </div>
            </div>

            <label className="block text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Projeto</label>
            <input
              value={projectPathInput}
              onChange={(event) => setProjectPathInput(event.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
              placeholder="D:\\projeto"
            />

            <label className="mt-4 block text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Pedido completo</label>
            <textarea
              value={mission}
              onChange={(event) => setMission(event.target.value)}
              rows={6}
              className="mt-2 w-full resize-none rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm leading-6 text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-orange-400/40"
              placeholder="Descreva a tarefa, contexto, risco e resultado esperado."
            />

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Tipo</span>
                <select
                  value={taskType}
                  onChange={(event) => setTaskType(event.target.value as TaskTypeInput)}
                  className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#101216] px-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
                >
                  {TASK_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Prioridade</span>
                <select
                  value={priority}
                  onChange={(event) => setPriority(event.target.value as PriorityInput)}
                  className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#101216] px-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
                >
                  {PRIORITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <textarea value={stackText} onChange={(event) => setStackText(event.target.value)} rows={3} className="resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-orange-400/40" placeholder="Stack opcional para projeto novo" />
              <textarea value={acceptanceText} onChange={(event) => setAcceptanceText(event.target.value)} rows={3} className="resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-orange-400/40" placeholder="Criterios extras opcionais" />
              <textarea value={knownFilesText} onChange={(event) => setKnownFilesText(event.target.value)} rows={3} className="resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-orange-400/40" placeholder="Arquivos conhecidos opcionais" />
              <textarea value={allowedFilesText} onChange={(event) => setAllowedFilesText(event.target.value)} rows={3} className="resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-orange-400/40" placeholder="Arquivos permitidos opcional" />
            </div>

            <textarea value={blockedFilesText} onChange={(event) => setBlockedFilesText(event.target.value)} rows={2} className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-orange-400/40" placeholder="Arquivos/pastas bloqueados" />

            <div className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
              <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                <SlidersHorizontal size={14} /> CEO
                <span className="ml-1 rounded-full border border-purple-400/30 bg-purple-400/10 px-2 py-0.5 text-[10px] font-normal normal-case tracking-normal text-purple-300">
                  executa como AI
                </span>
              </div>
              <AgentModelRow
                value={ceoAgent}
                onChange={setCeoAgent}
                getModelsForProvider={getModelsForProvider}
                onRefreshModels={refreshProviderModels}
                loadingModels={Boolean(loadingProviderModels[ceoAgent.provider])}
              />
            </div>

            <div className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
              <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                <SlidersHorizontal size={14} /> CTO
                <span className="ml-1 rounded-full border border-purple-400/30 bg-purple-400/10 px-2 py-0.5 text-[10px] font-normal normal-case tracking-normal text-purple-300">
                  planejamento
                </span>
              </div>
              <AgentModelRow
                value={ctoAgent}
                onChange={setCtoAgent}
                getModelsForProvider={getModelsForProvider}
                onRefreshModels={refreshProviderModels}
                loadingModels={Boolean(loadingProviderModels[ctoAgent.provider])}
              />
              <p className="mt-2 text-xs text-zinc-600">
                Se não configurado separadamente, herda o modelo do CEO. CTO também executa nas avaliações de correção do Reviewer.
              </p>
            </div>

            <div className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                  <Users size={14} /> Modelos disponiveis para delegacao
                </div>
                <button
                  type="button"
                  onClick={addAgentModel}
                  className="flex h-8 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-2 text-xs text-zinc-300 transition hover:border-orange-400/30 hover:text-orange-200"
                >
                  <Plus size={13} /> Adicionar
                </button>
              </div>
              <div className="space-y-2">
                {agentModels.map((item) => (
                  <AgentModelRow
                    key={item.id}
                    value={item}
                    onChange={(next) => updateAgentModel(item.id, next)}
                    onRemove={() => removeAgentModel(item.id)}
                    getModelsForProvider={getModelsForProvider}
                    onRefreshModels={refreshProviderModels}
                    loadingModels={Boolean(loadingProviderModels[item.provider])}
                  />
                ))}
              </div>
              {modelListMessage && (
                <div className="mt-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-400">
                  {modelListMessage}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={createPlan} disabled={busy || executing || !projectPath}>
                <GitBranch size={16} /> Criar plano
              </Button>
              <Button variant="secondary" onClick={approvePlan} disabled={busy || executing || !currentPlanId}>
                <CheckCircle2 size={16} /> Aprovar
              </Button>
              <Button variant="secondary" onClick={startPlan} disabled={busy || executing || !currentPlanId}>
                <Play size={16} /> Executar
              </Button>
              <Button variant="danger" onClick={cancelActiveTask} disabled={!activeTask?.id}>
                <Square size={14} /> Cancelar
              </Button>
            </div>

            {message && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
                {message}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <StatCard icon={<ClipboardList size={15} />} label="Tarefas" value={tasks.length} />
            <StatCard icon={<Activity size={15} />} label="Em andamento" value={runningCount} />
            <StatCard icon={<CheckCircle2 size={15} />} label="Concluidas" value={completedCount} />
            <StatCard icon={<PauseCircle size={15} />} label="Bloqueadas/falhas" value={failedCount} />
          </div>

          <BenchmarkPanel draft={draft} dashboard={benchmark} />
          <UsageDashboard usage={usage} />
        </section>

        <section className="min-w-0 space-y-5">
          <PlanPanel draft={draft} currentPlanId={currentPlanId} />

          <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
                  <Users size={19} />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">Board de tarefas</h2>
                  <div className="text-xs text-zinc-500">Agente e modelo aparecem em cada card</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={refreshAll} disabled={busy}>
                  <RefreshCw size={15} /> Atualizar
                </Button>
                <Button variant="danger" onClick={clearTaskBoard} disabled={busy || executing || tasks.length === 0}>
                  <Trash2 size={15} /> Limpar
                </Button>
              </div>
            </div>

            {tasks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-6 text-sm text-zinc-500">Nenhuma missao criada.</div>
            ) : (
              <TaskBoard
                tasks={tasks}
                selectedTaskId={selectedTaskId}
                onSelectTask={setSelectedTaskId}
                onExecuteTask={handleExecuteTask}
                onUpdateTaskModel={handleUpdateTaskModel}
                executingTaskId={executingTaskId}
              />
            )}
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-zinc-100">Timeline</h2>
                  <div className="truncate text-xs text-zinc-500">{selectedTask ? `${selectedTask.title} / ${modelLabel(selectedTask)}` : "selecione uma tarefa"}</div>
                </div>
                <Button variant="danger" onClick={cancelActiveTask} disabled={!activeTask?.id}>
                  <Square size={14} /> Cancelar ativo
                </Button>
              </div>

              {!details ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm text-zinc-500">Nenhum detalhe carregado.</div>
              ) : (
                <RunTimeline task={details.task} runs={details.runs} messages={details.messages} toolEvents={details.toolEvents} />
              )}
            </div>

            <FinalReportPanel report={finalReport} />
          </div>
        </section>
      </div>
    </div>
  );
}
