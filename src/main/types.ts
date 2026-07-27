export type LogPayload = {
  type: "info" | "erro" | "saida" | "debug";
  message: string;
};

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

export type PermissionRisk = {
  level: "baixo" | "medio" | "alto";
  title: string;
  reason: string;
  command?: string;
  canRemember: boolean;
};

export type PermissionRule = {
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

export type ToolEventStatus = "running" | "success" | "error" | "permission";

export type ToolEvent = {
  id: string;
  sessionId?: string;
  kind: "tool_start" | "tool_result" | "permission" | "info";
  toolName: string;
  status: ToolEventStatus;
  title: string;
  summary?: string;
  details?: string;
  createdAt: string;
  completedAt?: string;
};

export type AppSettings = {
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
  thinkingLevel: ThinkingLevel;
};

export type PermissionRequest = {
  requestId: string;
  promptId: string;
  question: string;
  type: number | string;
  toolName?: string;
  toolUseId?: string;
  argumentsJson?: string;
  risk?: PermissionRisk;
  command?: string;
  canRemember?: boolean;
  workspacePath?: string;
  signature?: string;
};

export type PermissionResponse = {
  requestId: string;
  reply: string;
};

export type StoredChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

export type ChatSession = {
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

export type ChatSessionListItem = Omit<ChatSession, "messages"> & {
  messageCount: number;
  lastMessage?: string;
};

export type FileChangeStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict" | "unknown";

export type FileChange = {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
};

export type FileDiffResult = {
  ok: boolean;
  message: string;
  file?: string;
  diff?: string;
};


export type DiagnosticStatus = "ok" | "warning" | "error" | "info";

export type DiagnosticCheck = {
  id: string;
  title: string;
  status: DiagnosticStatus;
  value?: string;
  details?: string;
};

export type DiagnosticPortProcess = {
  protocol?: string;
  address?: string;
  port: number;
  state?: string;
  pid?: string;
  raw: string;
};

export type EnvironmentDiagnosticReport = {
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

// ── Runtime Manager types ────────────────────────────────────────────

export type OpenClaudeRuntimeStatus =
  | "starting"
  | "ready"
  | "error"
  | "stopping"
  | "stopped";

export type OpenClaudeRuntime = {
  id: string;
  key: string;
  provider: ProviderId;
  baseUrl?: string;
  apiKeyHash?: string;
  port: number;
  target: string;
  status: OpenClaudeRuntimeStatus;
  processId?: number;
  startedAt: number;
  lastUsedAt: number;
  lastError?: string;
};

export type RuntimeConfigInput = {
  provider: ProviderId;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  thinkingLevel?: ThinkingLevel;
};

export type RuntimeLogPayload = {
  type: "info" | "erro" | "saida" | "debug";
  message: string;
  runtimeId?: string;
  provider?: string;
  target?: string;
};
