export {};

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

type PermissionMode = "perguntar" | "negar" | "permitir";

type PermissionRisk = {
  level: "baixo" | "medio" | "alto";
  title: string;
  reason: string;
  command?: string;
  canRemember: boolean;
};

type PermissionRule = {
  id: string;
  projectKey: string;
  workspacePath?: string;
  signature: string;
  command: string;
  question: string;
  decision: "allow" | "deny";
  riskLevel: PermissionRisk["level"];
  createdAt: string;
  updatedAt: string;
  enabled?: boolean;
};

type ApprovalHistoryItem = {
  id: string;
  taskId?: string;
  runId?: string;
  promptId: string;
  question: string;
  command?: string;
  riskLevel: "baixo" | "medio" | "alto";
  decision: "allow" | "deny" | "pending";
  canRemember: boolean;
  createdAt: string;
  decidedAt?: string;
};

type ToolEvent = {
  id: string;
  sessionId?: string;
  kind: "tool_start" | "tool_result" | "permission" | "info" | string;
  toolName: string;
  status: "running" | "success" | "error" | "permission" | string;
  title: string;
  summary?: string;
  details?: string;
  createdAt: string;
  completedAt?: string;
};

type AppSettings = {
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
  thinkingLevel?: "off" | "low" | "medium" | "high" | "max";
  orchestratorCeoAgent?: {
    provider: ProviderId;
    model: string;
  };
  orchestratorCtoAgent?: {
    provider: ProviderId;
    model: string;
  };
  orchestratorAgentModels?: Array<{
    provider: ProviderId;
    model: string;
  }>;
};

type StoredChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

type ChatSession = {
  id: string;
  title: string;
  summary: string;
  projectPath?: string;
  openClaudePath?: string;
  provider?: ProviderId;
  model?: string;
  createdAt: string;
  updatedAt: string;
  messages: StoredChatMessage[];
};

type ChatSessionListItem = Omit<ChatSession, "messages"> & {
  messageCount: number;
  lastMessage?: string;
};

type ModelOption = {
  id: string;
  label: string;
  free?: boolean;
  toolUseHint?: "bom" | "limitado" | "desconhecido";
};


type FileChangeStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict" | "unknown";

type FileChange = {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
};

type FileChangesResult = {
  ok: boolean;
  message: string;
  changes: FileChange[];
};

type FileDiffResult = {
  ok: boolean;
  message: string;
  file?: string;
  diff?: string;
};

type ProviderValidationResult = {
  ok: boolean;
  provider: ProviderId;
  model: string;
  status?: number;
  code?: number | string;
  kind?: string;
  title: string;
  message: string;
  suggestion?: string;
  suggestedModel?: string;
  models?: ModelOption[];
  raw?: string;
};



type DiagnosticStatus = "ok" | "warning" | "error" | "info";

type DiagnosticCheck = {
  id: string;
  title: string;
  status: DiagnosticStatus;
  value?: string;
  details?: string;
};

type DiagnosticPortProcess = {
  protocol?: string;
  address?: string;
  port: number;
  state?: string;
  pid?: string;
  raw: string;
};

type EnvironmentDiagnosticReport = {
  ok: boolean;
  generatedAt: string;
  platform: string;
  hostname: string;
  target: string;
  port: number;
  summary: DiagnosticCheck[];
  tools: DiagnosticCheck[];
  openClaude: DiagnosticCheck[];
  grpc: DiagnosticCheck[];
  provider: DiagnosticCheck[];
  orchestrator: DiagnosticCheck[];
  env: Record<string, string>;
  portProcesses: DiagnosticPortProcess[];
  recommendations: string[];
};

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
type OrchestratorTaskStatus = "draft" | "queued" | "running" | "waiting_permission" | "blocked" | "failed" | "completed" | "reviewing" | "cancelled";
type OrchestratorRole = "ceo" | "cto" | "senior" | "fullstack" | "pleno" | "qa" | "security" | "reviewer";

type OrchestratorTask = {
  id: string;
  parentTaskId?: string;
  projectId?: string;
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
  prompt: string;
  acceptanceCriteria: string[];
  requiresPremiumReview: boolean;
  premiumEscalatedReason?: string;
  failedAttempts: number;
  createdAt: string;
  updatedAt: string;
};

type OrchestratorIpcResult<T> = { ok: true; message: string; data: T } | { ok: false; message: string };

type ModelUsageDashboard = {
  projectPath?: string;
  generatedAt: string;
  totals: {
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costEstimate?: number;
    costEstimated: boolean;
    premiumRuns: number;
  };
  byModel: Array<{
    provider: string;
    model: string;
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costEstimate?: number;
    costEstimated: boolean;
    premium: boolean;
  }>;
  premium: Array<{
    runId: string;
    taskId: string;
    taskTitle: string;
    role: string;
    taskType: string;
    projectPath: string;
    provider: string;
    model: string;
    status: string;
    startedAt: string;
    finishedAt?: string;
    promptTokens: number;
    completionTokens: number;
    costEstimate?: number;
    premium: boolean;
    premiumReason?: string;
  }>;
  history: unknown[];
  limits: {
    daily?: number;
    monthly?: number;
    configured: boolean;
  };
};

type CreateOrchestratorPlanPayload = {
  mission: string;
  projectPath?: string;
  projectName?: string;
  taskType?: OrchestratorTaskType;
  priority?: OrchestratorPriority;
  stack?: string[];
  knownFiles?: string[];
  allowedFiles?: string[];
  blockedFiles?: string[];
  acceptanceCriteria?: string[];
  technicalRisks?: string[];
  ceoAgent?: {
    role?: OrchestratorRole;
    taskType?: OrchestratorTaskType;
    provider: string;
    model: string;
  };
  agentModels?: Array<{
    role: OrchestratorRole;
    taskType?: OrchestratorTaskType;
    provider: string;
    model: string;
  }>;
  availableModels?: Array<{
    provider: string;
    model: string;
  }>;
};

declare global {
  type OrchestratorIpcResult<T> = { ok: true; message: string; data: T } | { ok: false; message: string };
  interface Window {
    ocDesktop?: {
      appInfo: () => Promise<{ name: string; version: string }>;
      getSettings: () => Promise<AppSettings>;
      saveSettings: (payload: Partial<AppSettings>) => Promise<AppSettings>;
      listarModelosProvider: (payload?: Partial<AppSettings>) => Promise<{ ok: boolean; models: ModelOption[]; message: string }>;
      validarProvider: (payload?: Partial<AppSettings>) => Promise<ProviderValidationResult>;
      diagnosticarAmbiente: () => Promise<EnvironmentDiagnosticReport>;
      corrigirPortaGrpc: () => Promise<{ ok: boolean; message: string; killed: string[] }>;
      limparLocksTravadosOrquestrador: () => Promise<{ ok: boolean; message: string; cleared: number; paths: string[] }>;

      listarSessoes: () => Promise<ChatSessionListItem[]>;
      criarSessao: (payload?: Partial<ChatSession>) => Promise<ChatSession>;
      abrirSessao: (id: string) => Promise<ChatSession | null>;
      atualizarSessao: (id: string, patch: Partial<ChatSession>) => Promise<ChatSession | null>;
      anexarMensagensSessao: (id: string, messages: StoredChatMessage[]) => Promise<ChatSession | null>;
      atualizarResumoSessao: (id: string) => Promise<ChatSession | null>;
      excluirSessao: (id: string) => Promise<{ ok: boolean; deleted: number }>;

      listarAlteracoesArquivos: (workspacePath?: string) => Promise<FileChangesResult>;
      carregarDiffArquivo: (payload: { workspacePath?: string; file: string }) => Promise<FileDiffResult>;
      abrirArquivo: (payload: { workspacePath?: string; file: string }) => Promise<{ ok: boolean; message: string }>;
      desfazerAlteracaoArquivo: (payload: { workspacePath?: string; file: string }) => Promise<{ ok: boolean; message: string }>;

      selecionarPastaProjeto: () => Promise<string | null>;
      selecionarPastaOpenClaude: () => Promise<AppSettings | null>;
      iniciarOpenClaude: (openClaudePath?: string) => Promise<{ ok: boolean; message: string }>;
      pararOpenClaude: () => Promise<{ ok: boolean; message: string }>;
      testarConexao: (payload?: { protoPath?: string; target?: string }) => Promise<{ ok: boolean; message: string }>;
      enviarMensagem: (payload: {
        text: string;
        workspacePath?: string;
        protoPath?: string;
        target?: string;
        model?: string;
        sendModelOverGrpc?: boolean;
        sessionId?: string;
      }) => Promise<{ ok: boolean; message: string; promptTokens?: number; completionTokens?: number }>;
      responderPermissao: (payload: { requestId: string; reply: string }) => Promise<{ ok: boolean; message: string }>;
      listarRegrasPermissao: () => Promise<PermissionRule[]>;
      limparRegrasPermissao: () => Promise<{ ok: boolean; deleted: number }>;
      listarHistoricoPermissoes: () => Promise<ApprovalHistoryItem[]>;
      criarPlanoOrquestrador: (payload: CreateOrchestratorPlanPayload) => Promise<OrchestratorIpcResult<unknown>>;
      aprovarPlanoOrquestrador: (payload: { planId: string }) => Promise<OrchestratorIpcResult<{ planId: string; approved: boolean; tasks: OrchestratorTask[] }>>;
      listarTarefasOrquestrador: (payload?: { status?: OrchestratorTaskStatus }) => Promise<OrchestratorIpcResult<OrchestratorTask[]>>;
      carregarTarefaOrquestrador: (payload: { taskId: string }) => Promise<OrchestratorIpcResult<unknown>>;
      iniciarTarefaOrquestrador: (payload: { planId: string }) => Promise<OrchestratorIpcResult<unknown>>;
      cancelarExecucaoOrquestrador: (payload: { taskId?: string; runId?: string }) => Promise<OrchestratorIpcResult<unknown>>;
      executarTarefaUnicaOrquestrador: (payload: { taskId: string }) => Promise<OrchestratorIpcResult<unknown>>;
      atualizarModeloTarefaOrquestrador: (payload: { taskId: string; provider?: string; model?: string }) => Promise<OrchestratorIpcResult<OrchestratorTask>>;
      limparQuadroOrquestrador: () => Promise<OrchestratorIpcResult<{ ok: boolean; deleted: number }>>;
      listarBenchmarksOrquestrador: (payload?: { projectPath?: string; taskType?: OrchestratorTaskType }) => Promise<OrchestratorIpcResult<unknown>>;
      carregarUsoOrquestrador: (payload?: { projectPath?: string }) => Promise<OrchestratorIpcResult<ModelUsageDashboard>>;
      onOpenClaudeLog: (callback: (payload: { type: string; message: string }) => void) => () => void;
      onPermissionRequest: (callback: (payload: { requestId: string; promptId: string; question: string; type: number | string; toolName?: string; toolUseId?: string; argumentsJson?: string; risk?: PermissionRisk; command?: string; canRemember?: boolean }) => void) => () => void;
      onPermissionExpired: (callback: (payload: { requestId: string }) => void) => () => void;
      onToolEvent: (callback: (payload: ToolEvent) => void) => () => void;
      onTextChunk: (callback: (chunk: string) => void) => () => void;
    };
  }
}
