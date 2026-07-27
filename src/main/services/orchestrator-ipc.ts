import { ipcMain } from "electron";
import { resolveExistingDirectory, sanitizeProjectPathList } from "./security-utils";
import type { SettingsStore } from "./settings-store";
import type { PermissionResolver, ToolEventEmitter } from "./grpc-client";
import { BenchmarkService } from "../orchestrator/benchmark-service";
import { OrchestratorController, type CreateMissionPlanInput } from "../orchestrator/orchestrator-controller";
import { OrchestratorDatabase } from "../orchestrator/database";
import { Dispatcher } from "../orchestrator/dispatcher";
import { RunStore } from "../orchestrator/run-store";
import { TaskStore } from "../orchestrator/task-store";
import { UsageStore } from "../orchestrator/usage-store";
import { OpenClaudeRuntimeManager } from "./openclaude-runtime-manager";
import type { AppSettings, LogPayload } from "../types";
import type { AgentModelSelection, AvailableAgentModel, OrchestratorPriority, OrchestratorRole, OrchestratorTaskStatus, OrchestratorTaskType } from "../orchestrator/types";

type IpcResult<T> = { ok: true; message: string; data: T } | { ok: false; message: string };

type RegisterOrchestratorIpcInput = {
  settings: SettingsStore;
  askPermissionFor: (workspacePath?: string) => PermissionResolver;
  sendToolEvent: ToolEventEmitter;
  sendLog?: (payload: LogPayload) => void;
};

const TASK_TYPES: OrchestratorTaskType[] = [
  "planning",
  "backend",
  "frontend",
  "fullstack",
  "debugging",
  "security",
  "qa",
  "review",
  "documentation"
];

const PRIORITIES: OrchestratorPriority[] = ["low", "medium", "high", "critical"];
const ROLES: OrchestratorRole[] = ["ceo", "cto", "senior", "fullstack", "pleno", "qa", "security", "reviewer"];
const PROVIDERS = ["anthropic", "gemini", "openai", "deepseek", "openrouter", "ollama", "lmstudio", "github-models", "codex", "custom-openai", "xai", "venice", "xiaomi-mimo", "groq"];
const STATUSES: OrchestratorTaskStatus[] = [
  "draft",
  "queued",
  "running",
  "waiting_permission",
  "blocked",
  "failed",
  "completed",
  "reviewing",
  "cancelled"
];

function ok<T>(message: string, data: T): IpcResult<T> {
  return { ok: true, message, data };
}

function fail(error: unknown, fallback: string): IpcResult<never> {
  return { ok: false, message: error instanceof Error ? error.message : fallback };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function stringField(payload: Record<string, unknown>, field: string) {
  const value = payload[field];
  return typeof value === "string" ? value.trim() : "";
}

function stringArrayField(payload: Record<string, unknown>, field: string) {
  const value = payload[field];
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function optionalTaskType(value: unknown): OrchestratorTaskType | undefined {
  return typeof value === "string" && TASK_TYPES.includes(value as OrchestratorTaskType)
    ? (value as OrchestratorTaskType)
    : undefined;
}

function optionalPriority(value: unknown): OrchestratorPriority | undefined {
  return typeof value === "string" && PRIORITIES.includes(value as OrchestratorPriority)
    ? (value as OrchestratorPriority)
    : undefined;
}

function optionalStatus(value: unknown): OrchestratorTaskStatus | undefined {
  return typeof value === "string" && STATUSES.includes(value as OrchestratorTaskStatus)
    ? (value as OrchestratorTaskStatus)
    : undefined;
}

function optionalRole(value: unknown): OrchestratorRole | undefined {
  return typeof value === "string" && ROLES.includes(value as OrchestratorRole)
    ? (value as OrchestratorRole)
    : undefined;
}

function modelSelection(value: unknown, forcedRole?: OrchestratorRole): AgentModelSelection | undefined {
  if (!isRecord(value)) return undefined;
  const role = forcedRole || optionalRole(value.role);
  const provider = stringField(value, "provider");
  const model = stringField(value, "model");
  if (!role || !provider || !model) return undefined;
  if (!PROVIDERS.includes(provider)) throw new Error(`Provider invalido para ${role}.`);
  return {
    role,
    taskType: optionalTaskType(value.taskType),
    provider,
    model
  };
}

function modelSelectionArray(value: unknown): AgentModelSelection[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item) => modelSelection(item))
    .filter(Boolean) as AgentModelSelection[];
}

function availableModel(value: unknown): AvailableAgentModel | undefined {
  if (!isRecord(value)) return undefined;
  const provider = stringField(value, "provider");
  const model = stringField(value, "model");
  if (!provider || !model) return undefined;
  if (!PROVIDERS.includes(provider)) throw new Error("Provider invalido na lista de modelos disponiveis.");
  return { provider, model };
}

function availableModelArray(value: unknown): AvailableAgentModel[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => availableModel(item)).filter(Boolean) as AvailableAgentModel[];
}

function buildCreatePlanInput(payload: unknown, settings: AppSettings): CreateMissionPlanInput {
  if (!isRecord(payload)) throw new Error("Payload inválido.");

  const mission = stringField(payload, "mission");
  const projectPath = resolveExistingDirectory(stringField(payload, "projectPath") || settings.workspacePath || "", "Project path");
  if (!mission) throw new Error("Campo mission é obrigatório.");
  if (!projectPath) throw new Error("Campo projectPath é obrigatório.");

  const knownFiles = sanitizeProjectPathList(projectPath, stringArrayField(payload, "knownFiles"));
  const allowedFiles = sanitizeProjectPathList(projectPath, stringArrayField(payload, "allowedFiles"));
  const blockedFiles = sanitizeProjectPathList(projectPath, stringArrayField(payload, "blockedFiles"));

  return {
    mission,
    projectPath,
    projectName: stringField(payload, "projectName") || undefined,
    taskType: optionalTaskType(payload.taskType),
    priority: optionalPriority(payload.priority),
    stack: stringArrayField(payload, "stack"),
    knownFiles,
    allowedFiles,
    blockedFiles,
    acceptanceCriteria: stringArrayField(payload, "acceptanceCriteria"),
    technicalRisks: stringArrayField(payload, "technicalRisks"),
    ceoAgent: modelSelection(payload.ceoAgent, "ceo"),
    agentModels: modelSelectionArray(payload.agentModels),
    availableModels: availableModelArray(payload.availableModels),
    settings
  };
}

function requiredId(payload: unknown, field: string) {
  if (!isRecord(payload)) throw new Error("Payload inválido.");
  const id = stringField(payload, field);
  if (!id) throw new Error(`Campo ${field} é obrigatório.`);
  return id;
}

function optionalId(payload: unknown, field: string) {
  if (!isRecord(payload)) return "";
  return stringField(payload, field);
}

export function registerOrchestratorIpc(input: RegisterOrchestratorIpcInput) {
  const database = new OrchestratorDatabase();
  const taskStore = new TaskStore(database);
  const runStore = new RunStore(database);
  const benchmarkService = new BenchmarkService(database);
  const usageStore = new UsageStore(database);
  const runtimeManager = new OpenClaudeRuntimeManager();

  // Encaminha logs do RuntimeManager para o renderer
  runtimeManager.setLogHandler((payload) => {
    const message = `[Runtime ${payload.provider || "?"} | ${payload.target || "?"}] ${payload.message}`;
    input.sendLog?.({ type: payload.type, message });
  });

  const dispatcher = new Dispatcher(taskStore, runStore, undefined, 2, 1, runtimeManager);
  const controller = new OrchestratorController(database, taskStore, runStore, benchmarkService, dispatcher, undefined, undefined, undefined, runtimeManager);

  ipcMain.handle("orchestrator:create-plan", (_event, payload: unknown) => {
    try {
      const data = controller.createPlan(buildCreatePlanInput(payload, input.settings.get()));
      return ok("Plano criado.", data);
    } catch (error) {
      return fail(error, "Falha ao criar plano.");
    }
  });

  ipcMain.handle("orchestrator:approve-plan", (_event, payload: unknown) => {
    try {
      const data = controller.approvePlan(requiredId(payload, "planId"));
      return ok("Plano aprovado.", data);
    } catch (error) {
      return fail(error, "Falha ao aprovar plano.");
    }
  });

  ipcMain.handle("orchestrator:list-tasks", (_event, payload?: unknown) => {
    try {
      const status = isRecord(payload) ? optionalStatus(payload.status) : undefined;
      return ok("Tarefas carregadas.", taskStore.list(status));
    } catch (error) {
      return fail(error, "Falha ao listar tarefas.");
    }
  });

  ipcMain.handle("orchestrator:get-task", (_event, payload: unknown) => {
    try {
      const taskId = requiredId(payload, "taskId");
      const task = taskStore.get(taskId);
      if (!task) return { ok: false, message: "Tarefa não encontrada." };
      const runs = runStore.list(taskId);
      return ok("Tarefa carregada.", {
        task,
        runs,
        messages: runs.flatMap((run) => runStore.listMessages(run.id)),
        toolEvents: runs.flatMap((run) => runStore.listToolEvents(run.id))
      });
    } catch (error) {
      return fail(error, "Falha ao carregar tarefa.");
    }
  });

  ipcMain.handle("orchestrator:start-task", async (_event, payload: unknown) => {
    try {
      const planId = requiredId(payload, "planId");
      const plan = controller.getPlan(planId);
      const config = input.settings.get();
      const data = await controller.executePlan(
        planId,
        config,
        input.askPermissionFor(plan?.planTask.projectPath || config.workspacePath),
        input.sendToolEvent
      );
      return ok("Execução finalizada.", data);
    } catch (error) {
      return fail(error, "Falha ao iniciar tarefa.");
    }
  });

  ipcMain.handle("orchestrator:cancel-run", (_event, payload: unknown) => {
    try {
      const id = optionalId(payload, "taskId") || optionalId(payload, "runId");
      if (!id) throw new Error("Campo taskId ou runId é obrigatório.");
      const data = controller.cancelTask(id);
      return data.ok ? ok(data.message, data) : { ok: false, message: data.message };
    } catch (error) {
      return fail(error, "Falha ao cancelar execução.");
    }
  });

  ipcMain.handle("orchestrator:execute-single-task", async (_event, payload: unknown) => {
    try {
      const taskId = requiredId(payload, "taskId");
      const config = input.settings.get();
      const data = await controller.executeSingleTask(
        taskId,
        config,
        input.askPermissionFor(config.workspacePath),
        input.sendToolEvent
      );
      return data.ok ? ok(data.message, data) : { ok: false, message: data.message };
    } catch (error) {
      return fail(error, "Falha ao executar tarefa.");
    }
  });

  ipcMain.handle("orchestrator:update-task-model", (_event, payload: unknown) => {
    try {
      const taskId = requiredId(payload, "taskId");
      const provider = stringField(payload as Record<string, unknown>, "provider") || undefined;
      const model = stringField(payload as Record<string, unknown>, "model") || undefined;
      const updated = controller.updateTaskModel(taskId, provider, model);
      if (!updated) return { ok: false, message: "Tarefa não encontrada." };
      return ok("Tarefa atualizada.", updated);
    } catch (error) {
      return fail(error, "Falha ao atualizar tarefa.");
    }
  });

  ipcMain.handle("orchestrator:clear-board", () => {
    try {
      const data = taskStore.clearInactive();
      return ok(`${data.deleted} tarefa(s) removida(s) do quadro.`, data);
    } catch (error) {
      return fail(error, "Falha ao limpar quadro.");
    }
  });

  ipcMain.handle("orchestrator:list-benchmarks", (_event, payload: unknown) => {
    try {
      const record = isRecord(payload) ? payload : {};
      const projectPath = stringField(record, "projectPath") || input.settings.get().workspacePath || "";
      if (!projectPath) throw new Error("Campo projectPath é obrigatório.");
      const project = benchmarkService.findProjectByPath(projectPath);
      const taskType = optionalTaskType(record.taskType);
      const ranking = project ? benchmarkService.listProjectBenchmarks(project.id, taskType) : [];
      return ok("Benchmarks carregados.", { project, ranking });
    } catch (error) {
      return fail(error, "Falha ao listar benchmarks.");
    }
  });

  ipcMain.handle("orchestrator:usage-dashboard", (_event, payload?: unknown) => {
    try {
      const record = isRecord(payload) ? payload : {};
      const projectPath = stringField(record, "projectPath") || input.settings.get().workspacePath || "";
      const data = usageStore.dashboard(projectPath || undefined);
      return ok("Uso carregado.", data);
    } catch (error) {
      return fail(error, "Falha ao carregar uso.");
    }
  });

  return runtimeManager;
}
