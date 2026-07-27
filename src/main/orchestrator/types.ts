export type OrchestratorRole =
  | "ceo"
  | "cto"
  | "senior"
  | "fullstack"
  | "pleno"
  | "qa"
  | "security"
  | "reviewer";

export type OrchestratorTaskType =
  | "planning"
  | "backend"
  | "frontend"
  | "fullstack"
  | "debugging"
  | "security"
  | "qa"
  | "review"
  | "documentation";

export type OrchestratorPriority = "low" | "medium" | "high" | "critical";

export type OrchestratorTaskStatus =
  | "draft"
  | "queued"
  | "running"
  | "waiting_permission"
  | "blocked"
  | "failed"
  | "completed"
  | "reviewing"
  | "cancelled";

export type OrchestratorRunStatus = "running" | "failed" | "completed" | "cancelled";

export type OrchestratorPermissionRisk = "baixo" | "medio" | "alto";

export type OrchestratorDecision = "allow" | "deny" | "pending";

export type OrchestratorToolEventKind = "tool_start" | "tool_result" | "permission" | "info" | "error";

export type OrchestratorToolEventStatus = "running" | "success" | "error" | "permission";

export type PremiumEscalationTrigger =
  | "failed_attempts"
  | "test_failure_after_fix"
  | "security_sensitive"
  | "money_flow_sensitive"
  | "concurrency_sensitive"
  | "architecture_change"
  | "reviewer_critical"
  | "cto_critical"
  | "user_explicit_request";

export type AgentProfile = {
  id: string;
  name: string;
  role: OrchestratorRole;
  defaultProvider?: string;
  defaultModel?: string;
  allowedTaskTypes: OrchestratorTaskType[];
  canEditFiles: boolean;
  canRunCommands: boolean;
  canUsePremiumModel: boolean;
  systemPrompt: string;
  createdAt: string;
  updatedAt: string;
};

export type AgentModelScore = {
  id: string;
  agentId: string;
  provider: string;
  model: string;
  taskType: OrchestratorTaskType;
  score: number;
  createdAt: string;
  updatedAt: string;
};

export type AgentModelSelection = {
  role: OrchestratorRole;
  taskType?: OrchestratorTaskType;
  provider: string;
  model: string;
};

export type AvailableAgentModel = {
  provider: string;
  model: string;
};

export type OrchestratorProject = {
  id: string;
  path: string;
  name: string;
  stack: string[];
  createdAt: string;
  updatedAt: string;
};

export type ProjectBenchmark = {
  id: string;
  projectId: string;
  taskType: OrchestratorTaskType;
  provider: string;
  model: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  createdAt: string;
};

export type BenchmarkCandidateResult = {
  provider: string;
  model: string;
  response: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  inventedFiles: string[];
  ignoredInstructions: boolean;
};

export type PremiumModelPolicy = {
  model: string;
  provider: string;
  defaultRoles: OrchestratorRole[];
  canImplement: boolean;
  implementationMode: "critical_only";
  forbiddenUsages: Array<"benchmark_candidate" | "repetitive_patch" | "simple_qa" | "boilerplate_generation">;
  escalationTriggers: PremiumEscalationTrigger[];
  maxFailedAttemptsBeforeEscalation: number;
};

export type OrchestratorTask = {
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
  /** Files actually created/modified during execution. Populated by ensureWorkspaceChanged after task completes. */
  changedFiles: string[];
  prompt: string;
  acceptanceCriteria: string[];
  requiresPremiumReview: boolean;
  premiumEscalatedReason?: string;
  failedAttempts: number;
  createdAt: string;
  updatedAt: string;
};

export type OrchestratorRun = {
  id: string;
  taskId: string;
  agentId?: string;
  provider: string;
  model: string;
  status: OrchestratorRunStatus;
  startedAt: string;
  finishedAt?: string;
  promptTokens?: number;
  completionTokens?: number;
  costEstimate?: number;
  errorMessage?: string;
};

export type OrchestratorRunMessage = {
  id: string;
  runId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  createdAt: string;
};

export type OrchestratorToolEvent = {
  id: string;
  runId?: string;
  taskId?: string;
  kind: OrchestratorToolEventKind;
  toolName: string;
  status: OrchestratorToolEventStatus;
  title: string;
  summary?: string;
  details?: string;
  createdAt: string;
  completedAt?: string;
};

export type OrchestratorApproval = {
  id: string;
  taskId?: string;
  runId?: string;
  promptId: string;
  question: string;
  command?: string;
  riskLevel: OrchestratorPermissionRisk;
  decision: OrchestratorDecision;
  canRemember: boolean;
  createdAt: string;
  decidedAt?: string;
};

export type OrchestratorFileLock = {
  id: string;
  projectId: string;
  taskId: string;
  path: string;
  lockedByRunId?: string;
  expiresAt?: string;
  createdAt: string;
  releasedAt?: string;
};

export type ModelUsageRecord = {
  id: string;
  runId?: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  costEstimate?: number;
  createdAt: string;
};

export type OrchestratorAuditLog = {
  id: string;
  scope: "system" | "project" | "task" | "run" | "approval" | "benchmark";
  event: string;
  details: Record<string, string | number | boolean | null | string[]>;
  createdAt: string;
};

export type CtoPlan = {
  stackDetected: string[];
  architectureSummary: string;
  benchmarkRequired: boolean;
  tasks: OrchestratorTask[];
  technicalRisks: string[];
  acceptanceCriteria: string[];
  selectedModels: Array<{
    role: OrchestratorRole;
    taskType: OrchestratorTaskType;
    provider: string;
    model: string;
    reason: string;
  }>;
};

export type MissionFinalReport = {
  mission: string;
  status: "completed" | "failed" | "partial";
  ctoSummary: string;
  modelsUsed: Array<{ provider: string; model: string; role: OrchestratorRole }>;
  benchmarkUsed: boolean;
  premiumUsed: boolean;
  premiumReason?: string;
  executedTasks: string[];
  changedFiles: string[];
  plannedFiles?: string[];
  reviewedFiles?: string[];
  runtimesUsed?: string[];
  testsRun: string[];
  failuresFound: string[];
  residualRisks: string[];
  nextSteps: string[];
};