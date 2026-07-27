import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppSettings, ToolEvent } from "../types";
import type { PermissionResolver, ToolEventEmitter } from "../services/grpc-client";
import type { OpenClaudeRuntimeManager } from "../services/openclaude-runtime-manager";
import { BenchmarkService, type BenchmarkCandidateRun } from "./benchmark-service";
import { OrchestratorDatabase } from "./database";
import { Dispatcher, type DispatchResult } from "./dispatcher";
import { FileLockStore } from "./file-lock-store";
import { canTaskUsePremium, getPremiumEscalationReason, isPremiumModel, PREMIUM_MODEL_POLICY } from "./model-policy";
import { createRolePrompt, createTaskPrompt } from "./prompts";
import { QaService } from "./qa-service";
import { ReviewerService } from "./reviewer-service";
import { RunStore } from "./run-store";
import { TaskStore } from "./task-store";
import type {
  AgentModelSelection,
  AvailableAgentModel,
  BenchmarkCandidateResult,
  CtoPlan,
  MissionFinalReport,
  OrchestratorPriority,
  OrchestratorRole,
  OrchestratorTask,
  OrchestratorTaskType,
  ProjectBenchmark
} from "./types";

export type CreateMissionPlanInput = {
  mission: string;
  projectPath: string;
  projectName?: string;
  taskType?: OrchestratorTaskType;
  priority?: OrchestratorPriority;
  stack?: string[];
  knownFiles?: string[];
  allowedFiles?: string[];
  blockedFiles?: string[];
  acceptanceCriteria?: string[];
  technicalRisks?: string[];
  ceoAgent?: AgentModelSelection;
  ctoAgent?: AgentModelSelection;
  agentModels?: AgentModelSelection[];
  availableModels?: AvailableAgentModel[];
  settings: AppSettings;
};

export type MissionPlanDraft = {
  planId: string;
  approved: boolean;
  ceoDecision: {
    objetivo: string;
    escopo: string;
    prioridade: OrchestratorPriority;
    riscos_de_negocio: string[];
    encaminhar_para_cto: boolean;
  };
  ctoPlan: CtoPlan;
  benchmark?: {
    required: boolean;
    prompt: string;
    candidates: BenchmarkCandidateRun[];
    bestExisting?: ProjectBenchmark;
  };
};

export type ApprovedPlan = {
  planId: string;
  approved: boolean;
  tasks: OrchestratorTask[];
};

export type ExecutePlanResult = {
  ok: boolean;
  planId: string;
  results: DispatchResult[];
  finalReport: MissionFinalReport;
};

type AuditDetails = Record<string, string | number | boolean | null | string[]>;
const MAX_PARALLEL_TASKS = 2;

type SelectedModel = {
  provider: string;
  model: string;
  reason: string;
};

type WorkspaceSnapshot = Map<string, string>;

const SNAPSHOT_FILE_LIMIT = 8000;
const DEFAULT_SNAPSHOT_BLOCKED = new Set(["node_modules", ".git", "dist", "release", ".next", "build", "coverage"]);
const BENCHMARK_TASK_TITLE_PREFIX = "Benchmark:";

function normalizeRelativePath(value: string) {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/g, "");
}

function snapshotBlockedSet(blockedFiles: string[]) {
  return new Set([...DEFAULT_SNAPSHOT_BLOCKED, ...blockedFiles.map(normalizeRelativePath).filter(Boolean)]);
}

function isSnapshotBlocked(relativePath: string, blocked: Set<string>) {
  const clean = normalizeRelativePath(relativePath);
  if (!clean) return false;
  return Array.from(blocked).some((item) => clean === item || clean.startsWith(`${item}/`) || clean.split("/").includes(item));
}

function collectWorkspaceSnapshot(projectPath: string, blockedFiles: string[]): WorkspaceSnapshot {
  const root = path.resolve(projectPath);
  const snapshot: WorkspaceSnapshot = new Map();
  const blocked = snapshotBlockedSet(blockedFiles);

  const walk = (relativeDir: string) => {
    if (snapshot.size >= SNAPSHOT_FILE_LIMIT) return;
    const absoluteDir = path.join(root, relativeDir);
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (snapshot.size >= SNAPSHOT_FILE_LIMIT) break;
      const relative = normalizeRelativePath(path.posix.join(relativeDir.replace(/\\/g, "/"), entry.name));
      if (isSnapshotBlocked(relative, blocked)) continue;
      const absolute = path.join(root, relative);
      if (entry.isDirectory()) {
        walk(relative);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const stat = fs.statSync(absolute);
        snapshot.set(relative, `${stat.size}:${Math.floor(stat.mtimeMs)}`);
      } catch {
        continue;
      }
    }
  };

  walk("");
  return snapshot;
}

function changedFilesBetween(before: WorkspaceSnapshot, after: WorkspaceSnapshot) {
  const changed = new Set<string>();
  for (const [file, signature] of after.entries()) {
    if (before.get(file) !== signature) changed.add(file);
  }
  for (const file of before.keys()) {
    if (!after.has(file)) changed.add(file);
  }
  return Array.from(changed).sort();
}

function inferTaskType(mission: string): OrchestratorTaskType {
  const text = mission.toLowerCase();
  if (/\b(security|seguran|vulner|backdoor|permiss|auth)\b/.test(text)) return "security";
  if (/\b(front|ui|tela|layout|css|react|landing|page|pagina|página|site|web)\b/.test(text)) return "frontend";
  if (/\b(fullstack|ponta a ponta|api e tela)\b/.test(text)) return "fullstack";
  if (/\b(debug|bug|erro|falha|corrigir)\b/.test(text)) return "debugging";
  if (/\b(teste|qa|build|validar)\b/.test(text)) return "qa";
  if (/\b(doc|document)\b/.test(text)) return "documentation";
  return "backend";
}

function inferPriority(mission: string, taskType: OrchestratorTaskType): OrchestratorPriority {
  const text = mission.toLowerCase();
  if (/\b(critico|critica|critical|producao|dinheiro|pagamento|saque|deposito|auth|seguranca|vulner|backdoor|concorrencia|race condition)\b/.test(text)) {
    return "critical";
  }
  if (taskType === "security") return "critical";
  if (/\b(urgente|alta|high|quebrado|falhando|erro em producao|cliente|release)\b/.test(text)) return "high";
  if (/\b(simples|baixa|low|texto|documentacao)\b/.test(text)) return "low";
  return "medium";
}

function roleForTaskType(taskType: OrchestratorTaskType): OrchestratorRole {
  if (taskType === "frontend" || taskType === "fullstack") return "fullstack";
  if (taskType === "security") return "security";
  if (taskType === "qa") return "qa";
  if (taskType === "review") return "reviewer";
  if (taskType === "documentation") return "pleno";
  return "senior";
}

function defaultAcceptanceCriteria(taskType: OrchestratorTaskType) {
  if (taskType === "qa") return ["Rodar validações existentes sem inventar comando.", "Registrar falhas com evidência."];
  if (taskType === "security") return ["Apontar achados com evidência local.", "Não expor segredos completos."];
  return ["Preservar comportamento existente.", "Validar build ou teste aplicável.", "Registrar arquivos alterados e riscos residuais."];
}

function unique(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function detectProjectStack(projectPath: string) {
  const stack = new Set<string>();
  const exists = (file: string) => fs.existsSync(path.join(projectPath, file));
  const readJson = (file: string) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(projectPath, file), "utf8"));
    } catch {
      return null;
    }
  };

  const pkg = exists("package.json") ? readJson("package.json") : null;
  if (pkg) {
    stack.add("node");
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    if (deps.typescript) stack.add("typescript");
    if (deps.react) stack.add("react");
    if (deps.vite) stack.add("vite");
    if (deps.electron) stack.add("electron");
    if (deps.next) stack.add("next");
    if (deps.express) stack.add("express");
    if (deps["@nestjs/core"]) stack.add("nestjs");
  }

  if (exists("requirements.txt") || exists("pyproject.toml") || exists("setup.py")) stack.add("python");
  if (exists("manage.py")) stack.add("django");
  if (exists("composer.json")) stack.add("php");
  if (exists("artisan")) stack.add("laravel");
  if (exists("go.mod")) stack.add("go");
  if (exists("Cargo.toml")) stack.add("rust");
  if (exists("pom.xml") || exists("build.gradle")) stack.add("java");

  return Array.from(stack);
}

function cleanModelSelection(selection?: AgentModelSelection): AgentModelSelection | undefined {
  const role = selection?.role;
  const provider = selection?.provider?.trim();
  const model = selection?.model?.trim();
  if (!role || !provider || !model) return undefined;
  return {
    role,
    taskType: selection.taskType,
    provider,
    model
  };
}

function cleanAvailableModel(selection?: AvailableAgentModel): AvailableAgentModel | undefined {
  const provider = selection?.provider?.trim();
  const model = selection?.model?.trim();
  if (!provider || !model) return undefined;
  return { provider, model };
}

function permissionAccepted(reply: string) {
  const normalized = reply.trim().toLowerCase().replace(/^always:/, "");
  return normalized === "y" || normalized === "yes" || normalized === "s" || normalized === "sim" || normalized === "allow";
}

function normalizedLockPaths(task: OrchestratorTask) {
  const values = task.allowedFiles.length > 0 ? task.allowedFiles : ["."];
  const normalized = values.map((value) => {
    const clean = value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/g, "");
    return clean || ".";
  });
  return Array.from(new Set(normalized));
}

function isBenchmarkTask(task: OrchestratorTask) {
  return task.role === "cto" && task.taskType === "planning" && task.title.startsWith(BENCHMARK_TASK_TITLE_PREFIX);
}

/** Tarefas de planejamento/CTO e benchmark são estritamente read-only. */
function isPlanningOrBenchmark(task: OrchestratorTask) {
  return task.role === "cto" && task.taskType === "planning";
}

/** Ferramentas que alteram o workspace — devem ser bloqueadas para papéis read-only. */
const WRITE_TOOLS = new Set(["Bash", "Write", "Edit", "NotebookEdit"]);

/**
 * Envolve o callback de permissão para negar automaticamente
 * qualquer ferramenta de escrita. Ferramentas de leitura
 * (Read, Glob, Grep, WebSearch, etc.) continuam permitidas.
 */
function wrapReadOnlyPermission(
  askPermission?: PermissionResolver
): PermissionResolver | undefined {
  return async (request) => {
    const toolName = request.toolName || "";
    if (WRITE_TOOLS.has(toolName)) {
      return "n";
    }
    return askPermission ? askPermission(request) : "y";
  };
}

function lockPathsOverlap(a: OrchestratorTask, b: OrchestratorTask) {
  for (const left of normalizedLockPaths(a)) {
    for (const right of normalizedLockPaths(b)) {
      if (left === "." || right === ".") return true;
      if (left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)) return true;
    }
  }
  return false;
}

export class OrchestratorController {
  constructor(
    private readonly database = new OrchestratorDatabase(),
    private readonly taskStore = new TaskStore(database),
    private readonly runStore = new RunStore(database),
    private readonly benchmarkService = new BenchmarkService(database),
    private readonly dispatcher = new Dispatcher(taskStore, runStore),
    private readonly qaService = new QaService(taskStore, runStore),
    private readonly reviewerService = new ReviewerService(taskStore, runStore, dispatcher),
    private readonly fileLockStore = new FileLockStore(database),
    private readonly runtimeManager?: OpenClaudeRuntimeManager
  ) {
    // Wire RuntimeManager into the Dispatcher via its public setter
    if (runtimeManager) {
      dispatcher.setRuntimeManager(runtimeManager);
    }
  }

  createPlan(input: CreateMissionPlanInput): MissionPlanDraft {
    const mission = input.mission.trim();
    if (!mission) throw new Error("Missão vazia.");
    if (!input.projectPath.trim()) throw new Error("Project path vazio.");

    const taskType = input.taskType || inferTaskType(mission);
    const priority = input.priority || inferPriority(mission, taskType);
    const stack = unique(input.stack?.length ? input.stack : detectProjectStack(input.projectPath));
    const allowedFiles = unique(input.allowedFiles?.length ? input.allowedFiles : input.knownFiles || []);
    const blockedFiles = unique(input.blockedFiles || ["node_modules", "dist", "release", ".git"]);
    const acceptanceCriteria = unique(input.acceptanceCriteria?.length ? input.acceptanceCriteria : defaultAcceptanceCriteria(taskType));
    const technicalRisks = unique(input.technicalRisks || this.defaultTechnicalRisks(taskType));
    const workspaceSnapshot = collectWorkspaceSnapshot(input.projectPath, blockedFiles);
    const localContext = unique([
      ...stack,
      workspaceSnapshot.size === 0 ? "Workspace vazio: crie a estrutura minima real do projeto antes de concluir." : ""
    ]);
    const bestExisting = this.benchmarkService.getBestModel(input.projectPath, taskType) || undefined;
    const benchmarkRequired = !bestExisting;
    const benchmarkPrompt = this.benchmarkService.createPrompt({
      projectPath: input.projectPath,
      projectName: input.projectName,
      stack,
      taskType,
      mission,
      knownFiles: input.knownFiles
    });
    const benchmarkCandidates = benchmarkRequired
      ? this.createBenchmarkCandidates(input, benchmarkPrompt)
      : [];
    const ceoModel = this.selectCeoModel(input);
    const ctoModel = this.selectCtoModel(input, ceoModel);

    // CEO: avalia missão como chamada AI real antes do CTO
    const ceoTask = this.taskStore.create({
      projectPath: input.projectPath,
      title: `CEO: ${mission.slice(0, 80)}`,
      objective: mission,
      taskType: "planning",
      role: "ceo",
      provider: ceoModel.provider,
      model: ceoModel.model,
      status: "draft",
      priority,
      allowedFiles: [],
      blockedFiles: [],
      prompt: createRolePrompt({
        role: "ceo",
        objective: mission,
        projectPath: input.projectPath,
        taskType: "planning",
        mission,
        allowedFiles,
        blockedFiles,
        acceptanceCriteria,
        context: localContext
      }),
      acceptanceCriteria: ["Avaliar missão.", "Definir escopo e prioridade.", "Decidir encaminhar para CTO."],
      requiresPremiumReview: false
    });

    // CTO: read-only, analisa workspace e planeja tarefas
    const planTask = this.taskStore.create({
      projectPath: input.projectPath,
      title: `Plano CTO: ${mission.slice(0, 80)}`,
      objective: mission,
      taskType: "planning",
      role: "cto",
      provider: ctoModel.provider,
      model: ctoModel.model,
      status: "draft",
      priority,
      allowedFiles: [],
      blockedFiles: [],
      prompt: createRolePrompt({
        role: "cto",
        objective: mission,
        projectPath: input.projectPath,
        taskType: "planning",
        mission,
        allowedFiles,
        blockedFiles,
        acceptanceCriteria,
        context: localContext,
        evidence: input.knownFiles,
        availableModels: this.availableModelPool(input)
      }),
      acceptanceCriteria,
      requiresPremiumReview: priority === "critical"
    });

    const benchmarkTasks = benchmarkCandidates.map((candidate) => this.taskStore.create({
      parentTaskId: planTask.id,
      projectPath: input.projectPath,
      title: `${BENCHMARK_TASK_TITLE_PREFIX} ${candidate.label}`,
      objective: `Avaliar candidato ${candidate.provider}/${candidate.model} para ${taskType}.`,
      taskType: "planning",
      role: "cto",
      provider: candidate.provider,
      model: candidate.model,
      status: "draft",
      priority: "low",
      allowedFiles: [],
      blockedFiles: [],
      dependencies: [planTask.id],
      prompt: candidate.prompt,
      acceptanceCriteria: [
        "Responder somente JSON valido.",
        "Nao alterar arquivos.",
        "Nao inventar arquivos fora da lista conhecida."
      ],
      requiresPremiumReview: false
    }));

    const implementationTask = this.createImplementationTask({
      planTask,
      mission,
      taskType,
      priority,
      input,
      allowedFiles,
      blockedFiles,
      acceptanceCriteria,
      localContext,
      bestExisting,
      benchmarkTaskIds: benchmarkTasks.map((task) => task.id)
    });
    const qaTask = this.createQaTask(planTask, implementationTask, input, priority);
    const reviewerTask = this.createReviewerTask(planTask, implementationTask, qaTask, input, priority);
    const tasks = [ceoTask, planTask, ...benchmarkTasks, implementationTask, qaTask, reviewerTask];

    const ctoPlan: CtoPlan = {
      stackDetected: stack,
      architectureSummary: stack.length ? `Stack informada: ${stack.join(", ")}.` : "Stack ainda precisa ser confirmada por evidência local.",
      benchmarkRequired,
      tasks,
      technicalRisks,
      acceptanceCriteria,
      selectedModels: [
        {
          role: "ceo",
          taskType: "planning",
          provider: ceoModel.provider,
          model: ceoModel.model,
          reason: `${ceoModel.reason} (executa como chamada AI real)`
        },
        {
          role: "cto",
          taskType: "planning",
          provider: ctoModel.provider,
          model: ctoModel.model,
          reason: ctoModel.reason
        },
        {
          role: implementationTask.role,
          taskType,
          provider: implementationTask.provider || input.settings.provider,
          model: implementationTask.model || input.settings.model,
          reason: bestExisting ? `Modelo selecionado por benchmark salvo com score ${bestExisting.score}.` : "Modelo temporário até executar benchmark."
        },
        {
          role: "qa",
          taskType: "qa",
          provider: qaTask.provider || input.settings.provider,
          model: qaTask.model || input.settings.model,
          reason: "QA usa modelo configurado até existir ranking específico."
        },
        {
          role: "reviewer",
          taskType: "review",
          provider: reviewerTask.provider || input.settings.provider,
          model: reviewerTask.model || input.settings.model,
          reason: priority === "critical" ? "Revisão crítica pode solicitar escalonamento premium na execução." : "Revisão padrão com modelo configurado."
        }
      ]
    };

    this.audit("project", "mission_plan_created", {
      plan_id: planTask.id,
      project_path: input.projectPath,
      task_type: taskType,
      benchmark_required: benchmarkRequired,
      task_count: tasks.length
    });

    return {
      planId: planTask.id,
      approved: false,
      ceoDecision: {
        objetivo: mission,
        escopo: allowedFiles.length ? allowedFiles.join(", ") : "workspace informado",
        prioridade: priority,
        riscos_de_negocio: priority === "critical" ? ["mudança crítica exige revisão premium"] : [],
        encaminhar_para_cto: true
      },
      ctoPlan,
      benchmark: {
        required: benchmarkRequired,
        prompt: benchmarkPrompt,
        candidates: benchmarkCandidates,
        bestExisting
      }
    };
  }

  approvePlan(planId: string): ApprovedPlan {
    const planTask = this.taskStore.get(planId);
    if (!planTask) throw new Error("Plano não encontrado.");
    if (planTask.taskType !== "planning" || planTask.role !== "cto") throw new Error("Tarefa informada não é um plano CTO.");

    const approvedPlan = this.taskStore.updateStatus(planId, "queued");
    if (!approvedPlan) throw new Error("Falha ao aprovar plano.");
    const tasks = this.getPlanTasks(planId);

    this.audit("task", "mission_plan_approved", {
      plan_id: planId,
      task_count: tasks.length
    });

    return { planId, approved: true, tasks };
  }

  async executePlan(
    planId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ): Promise<ExecutePlanResult> {
    const planTask = this.taskStore.get(planId);
    if (!planTask) throw new Error("Plano não encontrado.");
    if (planTask.status !== "queued") throw new Error("Plano ainda não aprovado.");

    const openClaudePath = settings.openClaudePath;
    const results: DispatchResult[] = [];

    // Passo 1: CEO avalia a missão como chamada AI real
    const allPlanTasks = this.getPlanTasks(planId);
    const ceoTask = allPlanTasks.find((task) => task.role === "ceo" && task.taskType === "planning");
    if (ceoTask) {
      const ceoResult = await this.dispatcher.enqueue(ceoTask.id, settings, askPermission, emitToolEvent, openClaudePath);
      results.push(ceoResult);
      if (!ceoResult.ok) {
        this.taskStore.updateStatus(planId, "failed");
        return { ok: false, planId, results, finalReport: this.createFinalReport(planId, settings, results) };
      }
      // Injeta contexto do CEO no prompt do CTO
      this.injectCeoContextIntoCtoPrompt(planId, ceoResult.message, allPlanTasks);
    }

    // Passo 2: CTO planeja (read-only, usa contexto do CEO)
    const planResult = await this.dispatcher.enqueue(planTask.id, settings, askPermission, emitToolEvent, openClaudePath);
    results.push(planResult);

    const pendingTasks = new Map(
      allPlanTasks
        .filter((task) => task.id !== planId && task.id !== ceoTask?.id)
        .map((task) => [task.id, task])
    );
    let flowOk = planResult.ok;

    if (flowOk) {
      const benchmarkResult = await this.executePendingBenchmarks(planId, pendingTasks, settings, askPermission, emitToolEvent);
      results.push(...benchmarkResult.results);
      flowOk = benchmarkResult.ok;
    }

    const MAX_RETRIES_PER_TASK = 2;
    const retryCount = new Map<string, number>();

    while (flowOk && pendingTasks.size > 0) {
      const batch = this.nextParallelBatch(Array.from(pendingTasks.values()));
      if (batch.length === 0) {
        const blockedTask = Array.from(pendingTasks.values())[0];
        const blocked = this.taskStore.updateStatus(blockedTask.id, "blocked");
        results.push({ ok: false, taskId: blockedTask.id, message: blocked ? "Dependência não concluída." : "Tarefa não encontrada." });
        break;
      }

      const batchResults = await Promise.all(batch.map((task) => this.executeTaskWithGuards(task, settings, askPermission, emitToolEvent)));
      for (const task of batch) pendingTasks.delete(task.id);
      results.push(...batchResults);

      // Verifica se alguma review pediu correção via CTO ou falhou
      let hasRetry = false;
      for (let i = 0; i < batch.length; i++) {
        const task = batch[i];
        const result = batchResults[i];

        if (task.taskType !== "review" || result.ok) continue;

        const retries = (retryCount.get(task.id) || 0) + 1;

        if (result.needsCtoCorrection && retries <= MAX_RETRIES_PER_TASK) {
          // Fluxo autônomo: Reviewer → CTO avalia → agente corrige → QA → Review
          retryCount.set(task.id, retries);

          this.audit("task", "cto_correction_triggered", {
            review_task_id: task.id,
            retry_count: retries,
            max_retries: MAX_RETRIES_PER_TASK
          });

          // CTO avalia os achados e cria plano de correção
          const correctionPlanTask = this.createCtoCorrectionPlanTask(task, result.reviewerFindings || "", settings);
          const correctionPlanResult = await this.dispatcher.enqueue(
            correctionPlanTask.id, settings, askPermission, emitToolEvent, openClaudePath
          );
          results.push(correctionPlanResult);

          if (correctionPlanResult.ok) {
            // Cria nova tarefa de implementação com contexto de correção do CTO
            const correctionImplTask = this.createCtoCorrectionImplTask(
              task, correctionPlanTask, correctionPlanResult.message, settings
            );
            const correctionQaTask = this.taskStore.create({
              parentTaskId: planTask.id,
              projectPath: task.projectPath,
              title: `QA Correção: ${correctionImplTask.title.slice(0, 60)}`,
              objective: `Validar correção da tarefa: ${correctionImplTask.title}`,
              taskType: "qa",
              role: "qa",
              provider: correctionImplTask.provider,
              model: correctionImplTask.model,
              status: "draft",
              priority: task.priority,
              allowedFiles: task.allowedFiles,
              blockedFiles: task.blockedFiles,
              dependencies: [correctionImplTask.id],
              prompt: createRolePrompt({ role: "qa", objective: `Validar correção: ${correctionImplTask.objective}`, projectPath: task.projectPath, taskType: "qa", allowedFiles: task.allowedFiles, blockedFiles: task.blockedFiles, acceptanceCriteria: ["Validar que os achados do reviewer foram corrigidos."] }),
              acceptanceCriteria: ["Validar que os achados do reviewer foram corrigidos."],
              requiresPremiumReview: false
            });
            const correctionReviewTask = this.taskStore.create({
              parentTaskId: planTask.id,
              projectPath: task.projectPath,
              title: `Review Correção: ${correctionImplTask.title.slice(0, 60)}`,
              objective: `Revisar correção da tarefa: ${correctionImplTask.title}`,
              taskType: "review",
              role: "reviewer",
              provider: task.provider,
              model: task.model,
              status: "draft",
              priority: task.priority,
              allowedFiles: task.allowedFiles,
              blockedFiles: task.blockedFiles,
              dependencies: [correctionImplTask.id, correctionQaTask.id],
              prompt: createRolePrompt({ role: "reviewer", objective: `Revisar correção: ${correctionImplTask.objective}`, projectPath: task.projectPath, taskType: "review", allowedFiles: task.allowedFiles, blockedFiles: task.blockedFiles, acceptanceCriteria: ["Verificar que os achados anteriores foram corrigidos.", "Não reportar novos achados não relacionados à correção."] }),
              acceptanceCriteria: ["Verificar que os achados anteriores foram corrigidos."],
              requiresPremiumReview: false
            });

            pendingTasks.set(correctionImplTask.id, correctionImplTask);
            pendingTasks.set(correctionQaTask.id, correctionQaTask);
            pendingTasks.set(correctionReviewTask.id, correctionReviewTask);
          }

          // Marca a review original como concluída (foi tratada via CTO correction)
          this.taskStore.updateStatus(task.id, "completed");
          hasRetry = true;

        } else if (retries > MAX_RETRIES_PER_TASK) {
          this.audit("task", "review_correction_exhausted", {
            review_task_id: task.id,
            max_retries: MAX_RETRIES_PER_TASK
          });
        }
      }

      // Só para o fluxo se houve falha real sem possibilidade de correção
      if (!hasRetry && batchResults.some((result) => !result.ok)) {
        flowOk = false;
        break;
      }
    }

    // Usa flowOk (não results.some) para não marcar como falha resultados
    // intermediários de retries que foram superados pela correção CTO.
    const failed = !flowOk;
    this.taskStore.updateStatus(planId, failed ? "failed" : "completed");
    const finalReport = this.createFinalReport(planId, settings, results);

    this.audit("project", "mission_plan_finished", {
      plan_id: planId,
      status: finalReport.status,
      executed_tasks: finalReport.executedTasks
    });

    return {
      ok: !failed,
      planId,
      results,
      finalReport
    };
  }

  cancelTask(taskId: string) {
    return this.dispatcher.cancel(taskId);
  }

  /**
   * Executa uma única tarefa isoladamente (sem executar o plano inteiro).
   * Útil para reexecutar uma tarefa que falhou ou testar uma tarefa específica.
   */
  async executeSingleTask(
    taskId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ): Promise<DispatchResult> {
    const task = this.taskStore.get(taskId);
    if (!task) throw new Error("Tarefa não encontrada.");

    // Se a tarefa já está concluída ou rodando, não executa de novo
    if (task.status === "completed") {
      return { ok: false, taskId, message: "Tarefa já concluída." };
    }
    if (task.status === "running") {
      return { ok: false, taskId, message: "Tarefa já está em execução." };
    }

    const openClaudePath = settings.openClaudePath;
    const toolEventEmitter: ToolEventEmitter = (event) => {
      this.auditToolEvent(task.id, event);
      emitToolEvent?.(event);
    };

    // Se for QA ou Review, usa os serviços especializados
    if (task.taskType === "qa") {
      return this.qaService.runTask(task.id, settings, askPermission, toolEventEmitter, openClaudePath);
    }
    if (task.taskType === "review") {
      return this.reviewerService.runTask(task.id, settings, askPermission, toolEventEmitter, openClaudePath);
    }

    // Para outras tarefas, usa o dispatcher com guards (premium, file locks, workspace change)
    return this.executeTaskWithGuards(task, settings, askPermission, toolEventEmitter);
  }

  /**
   * Atualiza provider/model de uma tarefa existente.
   * Útil para corrigir uma tarefa com modelo incompatível sem recriar o plano.
   */
  updateTaskModel(taskId: string, provider?: string, model?: string): OrchestratorTask | null {
    const task = this.taskStore.get(taskId);
    if (!task) return null;

    const update: Partial<OrchestratorTask> = {};
    if (provider) update.provider = provider;
    if (model) update.model = model;

    return this.taskStore.update(taskId, update);
  }

  getPlan(planId: string) {
    const planTask = this.taskStore.get(planId);
    if (!planTask) return null;
    return {
      planTask,
      approved: planTask.status !== "draft",
      tasks: this.getPlanTasks(planId),
      dispatcher: this.dispatcher.status()
    };
  }

  private selectCeoModel(input: CreateMissionPlanInput): SelectedModel {
    const selected = cleanModelSelection(input.ceoAgent);
    if (selected) {
      return { provider: selected.provider, model: selected.model, reason: "CEO/modelo escolhido pelo usuario." };
    }
    return {
      provider: input.settings.provider,
      model: input.settings.model,
      reason: "Modelo configurado pelo usuario (fallback padrao do CEO)."
    };
  }

  private selectCtoModel(input: CreateMissionPlanInput, ceoModel: SelectedModel): SelectedModel {
    const selected = cleanModelSelection(input.ctoAgent);
    if (selected) {
      return { provider: selected.provider, model: selected.model, reason: "CTO/modelo escolhido pelo usuario." };
    }
    return { ...ceoModel, reason: "CTO herda modelo do CEO (nenhum modelo CTO configurado separadamente)." };
  }

  private availableModelPool(input: CreateMissionPlanInput) {
    const explicit = (input.availableModels || []).map(cleanAvailableModel).filter(Boolean) as AvailableAgentModel[];
    if (explicit.length > 0) return explicit;
    return (input.agentModels || []).map((item) => cleanAvailableModel(item)).filter(Boolean) as AvailableAgentModel[];
  }

  private createBenchmarkCandidates(input: CreateMissionPlanInput, prompt: string): BenchmarkCandidateRun[] {
    const pool = this.availableModelPool(input).filter((item) => !isPremiumModel(item.provider, item.model));
    if (pool.length === 0) return this.benchmarkService.createCandidateRuns(input.settings, prompt);
    return pool.map((item) => ({
      provider: item.provider,
      model: item.model,
      prompt,
      label: `${item.provider} - ${item.model}`,
      timeoutMs: 45000
    }));
  }

  private modelAllowed(input: CreateMissionPlanInput, provider?: string, model?: string) {
    const pool = this.availableModelPool(input);
    if (pool.length === 0 || !provider || !model) return true;
    return pool.some((item) => item.provider === provider && item.model === model);
  }

  private selectModelForRole(
    input: CreateMissionPlanInput,
    role: OrchestratorRole,
    taskType: OrchestratorTaskType,
    fallback: SelectedModel
  ): SelectedModel {
    const pool = this.availableModelPool(input).filter((item) => !isPremiumModel(item.provider, item.model));
    if (pool.length === 0) return fallback;

    // Estratégia baseada na posição do pool configurado pelo usuário:
    // O usuário organiza os modelos do melhor para o mais econômico.
    // QA: usa o último modelo (mais econômico — roda comandos existentes, não precisa de raciocínio complexo)
    // Security/Reviewer: usa o primeiro modelo (mais capaz — auditoria exige precisão)
    // Implementação: usa o primeiro modelo (qualidade > custo para código)
    const best = pool[0];
    const fast = pool[pool.length - 1];

    if (role === "qa") {
      return { provider: fast.provider, model: fast.model, reason: "Modelo econômico para QA (último na lista configurada)." };
    }
    if (role === "security" || role === "reviewer") {
      return { provider: best.provider, model: best.model, reason: "Melhor modelo disponível para revisão/segurança (primeiro na lista configurada)." };
    }
    // Senior, Fullstack, Pleno: melhor modelo disponível
    return { provider: best.provider, model: best.model, reason: "Melhor modelo disponível para implementação (primeiro na lista configurada)." };
  }

  private createImplementationTask(args: {
    planTask: OrchestratorTask;
    mission: string;
    taskType: OrchestratorTaskType;
    priority: OrchestratorPriority;
    input: CreateMissionPlanInput;
    allowedFiles: string[];
    blockedFiles: string[];
    acceptanceCriteria: string[];
    bestExisting?: ProjectBenchmark;
    localContext?: string[];
    benchmarkTaskIds?: string[];
  }) {
    const role = roleForTaskType(args.taskType);
    const benchmarkAllowed = this.modelAllowed(args.input, args.bestExisting?.provider, args.bestExisting?.model);
    const selected = this.selectModelForRole(args.input, role, args.taskType, {
      provider: benchmarkAllowed ? (args.bestExisting?.provider || args.input.settings.provider) : args.input.settings.provider,
      model: benchmarkAllowed ? (args.bestExisting?.model || args.input.settings.model) : args.input.settings.model,
      reason: benchmarkAllowed && args.bestExisting ? `Modelo selecionado por benchmark salvo com score ${args.bestExisting.score}.` : "Modelo configurado como fallback."
    });

    return this.taskStore.create({
      parentTaskId: args.planTask.id,
      projectPath: args.input.projectPath,
      title: `Executar: ${args.mission.slice(0, 80)}`,
      objective: args.mission,
      taskType: args.taskType,
      role,
      provider: selected.provider,
      model: selected.model,
      status: "draft",
      priority: args.priority,
      allowedFiles: args.allowedFiles,
      blockedFiles: args.blockedFiles,
      dependencies: args.benchmarkTaskIds || [],
      prompt: createRolePrompt({
        role,
        objective: args.mission,
        projectPath: args.input.projectPath,
        taskType: args.taskType,
        mission: args.mission,
        allowedFiles: args.allowedFiles,
        blockedFiles: args.blockedFiles,
        acceptanceCriteria: args.acceptanceCriteria,
        context: unique([...(args.localContext || []), ...(args.input.stack || [])]),
        evidence: args.input.knownFiles
      }),
      acceptanceCriteria: args.acceptanceCriteria,
      requiresPremiumReview: args.priority === "critical",
      premiumEscalatedReason: args.priority === "critical" ? "cto_critical" : undefined
    });
  }

  private createQaTask(
    planTask: OrchestratorTask,
    implementationTask: OrchestratorTask,
    input: CreateMissionPlanInput,
    priority: OrchestratorPriority
  ) {
    const objective = `Validar a tarefa: ${implementationTask.title}`;
    const selected = this.selectModelForRole(input, "qa", "qa", {
      provider: input.settings.provider,
      model: input.settings.model,
      reason: "Modelo configurado como fallback."
    });
    return this.taskStore.create({
      parentTaskId: planTask.id,
      projectPath: input.projectPath,
      title: `QA: ${implementationTask.title.slice(0, 80)}`,
      objective,
      taskType: "qa",
      role: "qa",
      provider: selected.provider,
      model: selected.model,
      status: "draft",
      priority,
      allowedFiles: input.allowedFiles || input.knownFiles || [],
      blockedFiles: input.blockedFiles || ["node_modules", "dist", "release", ".git"],
      dependencies: [implementationTask.id],
      prompt: createRolePrompt({
        role: "qa",
        objective,
        projectPath: input.projectPath,
        taskType: "qa",
        allowedFiles: input.allowedFiles || input.knownFiles || [],
        blockedFiles: input.blockedFiles || ["node_modules", "dist", "release", ".git"],
        acceptanceCriteria: ["Rodar validações existentes.", "Reportar falhas com evidência."],
        evidence: input.knownFiles
      }),
      acceptanceCriteria: ["Rodar validações existentes.", "Reportar falhas com evidência."],
      requiresPremiumReview: false
    });
  }

  private createReviewerTask(
    planTask: OrchestratorTask,
    implementationTask: OrchestratorTask,
    qaTask: OrchestratorTask,
    input: CreateMissionPlanInput,
    priority: OrchestratorPriority
  ) {
    const objective = `Revisar entrega da tarefa: ${implementationTask.title}`;
    const selected = this.selectModelForRole(input, "reviewer", "review", {
      provider: input.settings.provider,
      model: input.settings.model,
      reason: "Modelo configurado como fallback."
    });
    return this.taskStore.create({
      parentTaskId: planTask.id,
      projectPath: input.projectPath,
      title: `Review: ${implementationTask.title.slice(0, 80)}`,
      objective,
      taskType: "review",
      role: "reviewer",
      provider: selected.provider,
      model: selected.model,
      status: "draft",
      priority,
      allowedFiles: input.allowedFiles || input.knownFiles || [],
      blockedFiles: input.blockedFiles || ["node_modules", "dist", "release", ".git"],
      dependencies: [implementationTask.id, qaTask.id],
      prompt: createRolePrompt({
        role: "reviewer",
        objective,
        projectPath: input.projectPath,
        taskType: "review",
        allowedFiles: input.allowedFiles || input.knownFiles || [],
        blockedFiles: input.blockedFiles || ["node_modules", "dist", "release", ".git"],
        acceptanceCriteria: ["Revisar diff e contrato.", "Bloquear achado crítico."],
        evidence: input.knownFiles
      }),
      acceptanceCriteria: ["Revisar diff e contrato.", "Bloquear achado crítico."],
      requiresPremiumReview: priority === "critical",
      premiumEscalatedReason: priority === "critical" ? "reviewer_critical" : undefined
    });
  }

  private getPlanTasks(planId: string) {
    return this.taskStore
      .list()
      .filter((task) => task.id === planId || task.parentTaskId === planId)
      .sort((a, b) => this.taskOrder(a) - this.taskOrder(b));
  }

  private async executePendingBenchmarks(
    planId: string,
    pendingTasks: Map<string, OrchestratorTask>,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ): Promise<{ ok: boolean; results: DispatchResult[] }> {
    const benchmarkTasks = Array.from(pendingTasks.values()).filter(isBenchmarkTask);
    if (benchmarkTasks.length === 0) return { ok: true, results: [] };

    const results: DispatchResult[] = [];
    const evaluated: BenchmarkCandidateResult[] = [];
    const planTask = this.taskStore.get(planId);
    const implementationTask = Array.from(pendingTasks.values()).find((task) => !isBenchmarkTask(task) && !["qa", "review", "planning"].includes(task.taskType));
    const taskType = implementationTask?.taskType || "backend";
    const knownFiles = unique([
      ...(planTask?.allowedFiles || []),
      ...(implementationTask?.allowedFiles || [])
    ]);

    for (const task of benchmarkTasks) {
      // Verifica cache: se já existe benchmark salvo para este provider+model no projeto
      const cachedBenchmark = this.findCachedBenchmark(
        planTask?.projectPath || implementationTask?.projectPath || "",
        taskType,
        task.provider || "",
        task.model || ""
      );

      if (cachedBenchmark) {
        // Reusa resultado em cache — não chama a API
        this.taskStore.updateStatus(task.id, "completed");
        evaluated.push({
          provider: cachedBenchmark.provider,
          model: cachedBenchmark.model,
          response: `[cache] score=${cachedBenchmark.score}`,
          score: cachedBenchmark.score,
          strengths: cachedBenchmark.strengths,
          weaknesses: cachedBenchmark.weaknesses,
          inventedFiles: [],
          ignoredInstructions: false
        });
        results.push({ ok: true, taskId: task.id, message: `Benchmark reutilizado do cache: ${cachedBenchmark.provider}/${cachedBenchmark.model} score=${cachedBenchmark.score}` });
        pendingTasks.delete(task.id);
        this.audit("benchmark", "benchmark_cache_hit", {
          plan_id: planId,
          provider: cachedBenchmark.provider,
          model: cachedBenchmark.model,
          cached_score: cachedBenchmark.score
        });
        continue;
      }

      const result = await this.executeTaskWithGuards(task, settings, askPermission, emitToolEvent);
      results.push(result);
      pendingTasks.delete(task.id);

      if (!result.ok) {
        // Falha parcial: registra mas continua com outros candidatos
        this.audit("benchmark", "benchmark_candidate_failed", {
          plan_id: planId,
          task_id: task.id,
          provider: task.provider || settings.provider,
          model: task.model || settings.model,
          error: result.message
        });
        continue;
      }
      const current = this.taskStore.get(task.id) || task;
      evaluated.push(this.benchmarkService.evaluateCandidate({
        provider: current.provider || settings.provider,
        model: current.model || settings.model,
        response: result.message,
        knownFiles
      }));
    }

    // Só falha se TODOS os candidatos falharam (sem cache e sem sucesso)
    const allFailed = benchmarkTasks.length > 0 && evaluated.length === 0 && results.every((r) => !r.ok);
    if (allFailed) {
      const message = "Benchmark necessario, mas nenhum candidato retornou resposta valida para avaliacao.";
      this.audit("benchmark", "benchmark_failed", {
        plan_id: planId,
        reason: "no_successful_candidate"
      });
      return {
        ok: false,
        results: [{ ok: false, taskId: planId, message }]
      };
    }

    const ranking = this.benchmarkService.persistRanking({
      projectPath: planTask?.projectPath || implementationTask?.projectPath || "",
      projectName: planTask ? path.basename(planTask.projectPath) : undefined,
      stack: detectProjectStack(planTask?.projectPath || implementationTask?.projectPath || ""),
      taskType,
      results: evaluated
    });

    if (!ranking.selected) {
      const message = "Benchmark executado, mas nenhum modelo foi selecionado no ranking.";
      return {
        ok: false,
        results: [...results, { ok: false, taskId: planId, message }]
      };
    }

    this.applyBenchmarkSelection(planId, ranking.selected);
    this.audit("benchmark", "benchmark_executed", {
      plan_id: planId,
      candidates: evaluated.length,
      selected_provider: ranking.selected.provider,
      selected_model: ranking.selected.model,
      selected_score: ranking.selected.score
    });

    return { ok: true, results };
  }

  private applyBenchmarkSelection(planId: string, selected: ProjectBenchmark) {
    const tasks = this.getPlanTasks(planId);
    for (const task of tasks) {
      if (isBenchmarkTask(task)) continue;
      if (task.id === planId) continue;
      if (["qa", "review", "planning"].includes(task.taskType)) continue;
      this.taskStore.update(task.id, {
        provider: selected.provider,
        model: selected.model
      });
    }
  }

  /**
   * Busca um benchmark já salvo para o mesmo projeto/taskType/provider/model.
   * Retorna null se não existir cache válido.
   */
  private findCachedBenchmark(
    projectPath: string,
    taskType: OrchestratorTaskType,
    provider: string,
    model: string
  ): ProjectBenchmark | null {
    if (!projectPath || !provider || !model) return null;
    const project = this.benchmarkService.findProjectByPath(projectPath);
    if (!project) return null;
    const all = this.benchmarkService.listProjectBenchmarks(project.id, taskType);
    return all.find((item) => item.provider === provider && item.model === model) || null;
  }

  private taskOrder(task: OrchestratorTask) {
    if (task.taskType === "planning") return 0;
    if (task.taskType === "qa") return 20;
    if (task.taskType === "review") return 30;
    return 10;
  }

  private dependenciesCompleted(task: OrchestratorTask) {
    return task.dependencies.every((dependencyId) => this.taskStore.get(dependencyId)?.status === "completed");
  }

  private nextParallelBatch(tasks: OrchestratorTask[]) {
    const ready = tasks.filter((task) => this.dependenciesCompleted(task));
    const workerTasks = ready.filter((task) => task.taskType !== "qa" && task.taskType !== "review");
    const candidates = (workerTasks.length > 0 ? workerTasks : ready).sort((a, b) => this.taskOrder(a) - this.taskOrder(b));
    const batch: OrchestratorTask[] = [];

    for (const task of candidates) {
      if (batch.length >= MAX_PARALLEL_TASKS) break;
      if (batch.some((selected) => lockPathsOverlap(selected, task))) continue;
      batch.push(task);
    }

    return batch;
  }

  private async executeTaskWithGuards(
    task: OrchestratorTask,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ): Promise<DispatchResult> {
    const toolEventEmitter: ToolEventEmitter = (event) => {
      this.auditToolEvent(task.id, event);
      emitToolEvent?.(event);
    };
    const prepared = await this.preparePremiumExecution(task, askPermission);
    if (!prepared.ok) return prepared;

    const executableTask = "task" in prepared && prepared.task ? prepared.task : task;

    // Planning/CTO/benchmark sao estritamente read-only.
    // Bloqueia ferramentas de escrita no nivel de permissao,
    // independente do prompt ou metadado allowedFiles.
    const effectivePermission = isPlanningOrBenchmark(executableTask)
      ? wrapReadOnlyPermission(askPermission)
      : askPermission;

    const lockResult = this.fileLockStore.acquireForTask(executableTask);
    if (!lockResult.ok) {
      this.taskStore.updateStatus(executableTask.id, "blocked");
      this.audit("task", "file_lock_conflict", {
        task_id: executableTask.id,
        conflict_task_id: lockResult.conflict.taskId,
        path: lockResult.conflict.path
      });
      return { ok: false, taskId: executableTask.id, message: lockResult.message };
    }

    const snapshotBefore = this.requiresWorkspaceChange(executableTask)
      ? collectWorkspaceSnapshot(executableTask.projectPath, executableTask.blockedFiles)
      : null;

    try {
      const result = await this.executeTask(executableTask, settings, effectivePermission, toolEventEmitter);
      if (result.ok && snapshotBefore) return this.ensureWorkspaceChanged(executableTask, result, snapshotBefore);
      return result;
    } finally {
      this.fileLockStore.releaseTask(executableTask.id);
    }
  }

  private requiresWorkspaceChange(task: OrchestratorTask) {
    return ["senior", "fullstack", "pleno"].includes(task.role)
      && !["planning", "qa", "review"].includes(task.taskType);
  }

  private ensureWorkspaceChanged(task: OrchestratorTask, result: DispatchResult, snapshotBefore: WorkspaceSnapshot): DispatchResult {
    const changedFiles = changedFilesBetween(snapshotBefore, collectWorkspaceSnapshot(task.projectPath, task.blockedFiles));
    if (changedFiles.length === 0) {
      const message = "Nenhuma alteracao de arquivo foi detectada. A tarefa nao pode ser marcada como concluida sem modificar o workspace.";
      const current = this.taskStore.get(task.id) || task;
      if (result.runId) {
        this.runStore.addToolEvent({
          runId: result.runId,
          taskId: task.id,
          kind: "tool_result",
          toolName: "workspace.change_check",
          status: "error",
          title: "Nenhuma alteracao detectada",
          summary: message,
          completedAt: new Date().toISOString()
        });
        this.runStore.fail(result.runId, message);
      }
      this.taskStore.update(task.id, { status: "failed", failedAttempts: current.failedAttempts + 1 });
      return { ok: false, taskId: task.id, runId: result.runId, message };
    }

    const current = this.taskStore.get(task.id) || task;
    this.taskStore.update(task.id, {
      allowedFiles: unique([...current.allowedFiles, ...changedFiles]),
      changedFiles: unique([...(current.changedFiles || []), ...changedFiles])
    });
    if (result.runId) {
      this.runStore.addToolEvent({
        runId: result.runId,
        taskId: task.id,
        kind: "tool_result",
        toolName: "workspace.change_check",
        status: "success",
        title: "Alteracoes detectadas",
        summary: changedFiles.join(", "),
        completedAt: new Date().toISOString()
      });
    }
    return result;
  }

  private executeTask(
    task: OrchestratorTask,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ) {
    const openClaudePath = settings.openClaudePath;
    if (task.taskType === "qa") return this.qaService.runTask(task.id, settings, askPermission, emitToolEvent, openClaudePath);
    if (task.taskType === "review") return this.reviewerService.runTask(task.id, settings, askPermission, emitToolEvent, openClaudePath);
    return this.dispatcher.enqueue(task.id, settings, askPermission, emitToolEvent, openClaudePath);
  }

  private async preparePremiumExecution(
    task: OrchestratorTask,
    askPermission?: PermissionResolver
  ): Promise<{ ok: true; task?: OrchestratorTask } | DispatchResult> {
    const wantsPremium = isPremiumModel(task.provider, task.model);
    const reason = getPremiumEscalationReason(task);
    const shouldEscalate = !wantsPremium && Boolean(reason) && canTaskUsePremium(task, reason);

    if (!wantsPremium && !shouldEscalate) return { ok: true };

    if (!reason || !canTaskUsePremium(task, reason)) {
      this.taskStore.updateStatus(task.id, "blocked");
      return {
        ok: false,
        taskId: task.id,
        message: "Uso premium bloqueado: GPT 5.5 nao possui motivo valido para esta tarefa."
      };
    }

    if (!askPermission) {
      this.taskStore.updateStatus(task.id, "blocked");
      return {
        ok: false,
        taskId: task.id,
        message: `Uso premium bloqueado sem confirmacao visual. Motivo: ${reason}.`
      };
    }

    this.taskStore.updateStatus(task.id, "waiting_permission");
    const reply = await askPermission({
      requestId: `premium-${randomUUID()}`,
      promptId: task.id,
      question: `Permitir uso premium do ${PREMIUM_MODEL_POLICY.model} nesta tarefa?\nMotivo: ${reason}`,
      type: "PREMIUM_MODEL",
      toolName: "premium.model",
      toolUseId: task.id,
      argumentsJson: JSON.stringify({
        provider: PREMIUM_MODEL_POLICY.provider,
        model: PREMIUM_MODEL_POLICY.model,
        reason,
        taskId: task.id
      }),
      command: `${PREMIUM_MODEL_POLICY.provider}:${PREMIUM_MODEL_POLICY.model}`,
      workspacePath: task.projectPath,
      canRemember: false,
      risk: {
        level: "alto",
        title: "Custo alto",
        reason: `Escalonamento premium solicitado por: ${reason}.`,
        command: `${PREMIUM_MODEL_POLICY.provider}:${PREMIUM_MODEL_POLICY.model}`,
        canRemember: false
      }
    });

    if (!permissionAccepted(reply)) {
      this.taskStore.updateStatus(task.id, "blocked");
      this.audit("approval", "premium_model_denied", {
        task_id: task.id,
        reason,
        model: PREMIUM_MODEL_POLICY.model
      });
      return {
        ok: false,
        taskId: task.id,
        message: `Uso premium negado pelo usuario. Motivo: ${reason}.`
      };
    }

    const updated = this.taskStore.update(task.id, {
      provider: PREMIUM_MODEL_POLICY.provider,
      model: PREMIUM_MODEL_POLICY.model,
      status: task.status,
      requiresPremiumReview: true,
      premiumEscalatedReason: reason
    });
    this.audit("approval", "premium_model_allowed", {
      task_id: task.id,
      reason,
      model: PREMIUM_MODEL_POLICY.model
    });
    return { ok: true, task: updated || task };
  }

  private createFinalReport(planId: string, settings: AppSettings, results: DispatchResult[]): MissionFinalReport {
    const tasks = this.getPlanTasks(planId);
    const planTask = tasks.find((task) => task.id === planId);
    const failedResults = results.filter((result) => !result.ok);
    const status: MissionFinalReport["status"] = failedResults.length ? "partial" : "completed";

    // changedFiles: files actually modified during execution (set by ensureWorkspaceChanged).
    // For tasks without workspace-change tracking, falls back to allowedFiles as best-effort.
    const implementationTasks = tasks.filter((task) =>
      ["senior", "fullstack", "pleno"].includes(task.role) &&
      !["planning", "qa", "review"].includes(task.taskType)
    );
    const changedFiles = unique(implementationTasks.flatMap((task) =>
      task.changedFiles && task.changedFiles.length > 0 ? task.changedFiles : task.allowedFiles
    ));

    // Arquivos previstos no plano (allowedFiles originais do plano CTO)
    const plannedFiles = unique((planTask?.allowedFiles || []));
    const reviewedFiles = unique(tasks
      .filter((task) => task.taskType === "review")
      .flatMap((task) => task.allowedFiles));

    const executedTaskIds = new Set(results.map((result) => result.taskId));

    // Runtimes usados (extraídos dos resultados do dispatcher)
    const runtimesUsed = unique(
      results
        .filter((result) => result.runtimeTarget && result.runtimeProvider)
        .map((result) => `${result.runtimeProvider} → ${result.runtimeTarget}`)
    );

    return {
      mission: planTask?.objective || "",
      status,
      ctoSummary: status === "completed" ? "Fluxo serial concluído." : "Fluxo serial interrompido por falha.",
      modelsUsed: tasks
        .filter((task) => executedTaskIds.has(task.id) && task.status === "completed" && task.provider && task.model)
        .map((task) => ({ provider: task.provider || settings.provider, model: task.model || settings.model, role: task.role })),
      benchmarkUsed: tasks.some((task) => isBenchmarkTask(task) && executedTaskIds.has(task.id) && task.status === "completed"),
      premiumUsed: tasks.some((task) => executedTaskIds.has(task.id) && task.status === "completed" && isPremiumModel(task.provider, task.model)),
      premiumReason: tasks.find((task) => executedTaskIds.has(task.id) && isPremiumModel(task.provider, task.model))?.premiumEscalatedReason,
      executedTasks: results.map((result) => result.taskId),
      changedFiles,
      plannedFiles: plannedFiles.length ? plannedFiles : undefined,
      reviewedFiles: reviewedFiles.length ? reviewedFiles : undefined,
      runtimesUsed: runtimesUsed.length ? runtimesUsed : undefined,
      testsRun: tasks.filter((task) => task.taskType === "qa" && task.status === "completed").map((task) => task.title),
      failuresFound: failedResults.map((result) => result.message),
      residualRisks: failedResults.length
        ? ["Revisar tarefa que falhou antes de entregar."]
        : tasks.some((task) => task.taskType === "review" && task.status === "completed")
          ? ["Reviewer concluido sem achado critico; risco residual registrado no run."]
          : [],
      nextSteps: failedResults.length ? ["Corrigir falha registrada e executar nova rodada."] : []
    };
  }

  private defaultTechnicalRisks(taskType: OrchestratorTaskType) {
    if (taskType === "security") return ["segredo exposto", "bypass de permissão", "path traversal"];
    if (taskType === "debugging") return ["corrigir sintoma sem causa raiz", "quebrar fluxo legado"];
    if (taskType === "frontend") return ["quebrar UI existente", "sobrepor conteúdo em telas pequenas"];
    return ["regressão de contrato", "alteração fora do escopo", "falha de validação"];
  }

  private auditToolEvent(taskId: string, event: ToolEvent) {
    this.audit("run", "tool_event", {
      task_id: taskId,
      tool_name: event.toolName,
      status: event.status,
      title: event.title
    });
  }

  /**
   * Injeta o contexto da decisão CEO no prompt do CTO.
   * Chamado após o CEO executar com sucesso.
   */
  private injectCeoContextIntoCtoPrompt(planId: string, ceoOutput: string, allPlanTasks: OrchestratorTask[]) {
    const ctoTask = allPlanTasks.find((task) => task.id === planId);
    if (!ctoTask) return;

    // Extrai JSON do CEO se possível
    let ceoSummary = ceoOutput.slice(0, 1200);
    try {
      const parsed = JSON.parse(ceoOutput);
      const parts = [
        parsed.objetivo ? `Objetivo validado pelo CEO: ${parsed.objetivo}` : "",
        parsed.escopo ? `Escopo: ${parsed.escopo}` : "",
        parsed.prioridade ? `Prioridade: ${parsed.prioridade}` : "",
        Array.isArray(parsed.riscos_de_negocio) && parsed.riscos_de_negocio.length
          ? `Riscos de negócio: ${parsed.riscos_de_negocio.join("; ")}` : ""
      ].filter(Boolean);
      if (parts.length > 0) ceoSummary = parts.join("\n");
    } catch { /* usa o output bruto */ }

    const updatedPrompt = `[CONTEXTO DO CEO]
${ceoSummary}

${ctoTask.prompt || ""}`;
    this.taskStore.update(ctoTask.id, { prompt: updatedPrompt });
  }

  /**
   * Cria tarefa de planejamento de correção para o CTO.
   * O CTO analisa os achados do Reviewer e define o que corrigir.
   */
  private createCtoCorrectionPlanTask(
    reviewerTask: OrchestratorTask,
    reviewerFindings: string,
    settings: AppSettings
  ): OrchestratorTask {
    return this.taskStore.create({
      parentTaskId: reviewerTask.parentTaskId,
      projectPath: reviewerTask.projectPath,
      title: `CTO Avaliação de Correção: ${reviewerTask.objective.slice(0, 60)}`,
      objective: `Analisar achados do Reviewer e criar plano de correção direcionado para: ${reviewerTask.objective}`,
      taskType: "planning",
      role: "cto",
      provider: settings.provider,
      model: settings.model,
      status: "draft",
      priority: reviewerTask.priority,
      allowedFiles: [],
      blockedFiles: [],
      dependencies: [reviewerTask.id],
      prompt: [
        "Papel: CTO — Avaliação de Correção",
        `Projeto: ${reviewerTask.projectPath}`,
        `Objetivo original: ${reviewerTask.objective}`,
        "",
        "Achados do Reviewer que precisam ser corrigidos:",
        reviewerFindings.slice(0, 3000),
        "",
        "Instruções:",
        "- Analise cada achado e defina exatamente quais arquivos e funções precisam ser corrigidos.",
        "- Não repita o trabalho que já estava correto.",
        "- Seja específico: arquivo + linha + o que alterar.",
        "- Escolha o agente mais adequado para a correção (role: senior|fullstack|pleno|security).",
        "- Não invente arquivos ou funções que não existem.",
        "",
        "Formato de resposta:",
        '{"plano_correcao":"","arquivos_afetados":[],"role_recomendado":"senior|fullstack|pleno","instrucoes_especificas":[],"riscos_residuais":[]}'
      ].join("\n"),
      acceptanceCriteria: ["Plano de correção direcionado e específico.", "Sem invenção de arquivos."],
      requiresPremiumReview: false
    });
  }

  /**
   * Cria tarefa de implementação de correção baseada no plano do CTO.
   */
  private createCtoCorrectionImplTask(
    reviewerTask: OrchestratorTask,
    correctionPlanTask: OrchestratorTask,
    ctoPlanOutput: string,
    settings: AppSettings
  ): OrchestratorTask {
    // Determina role baseado no plano CTO
    let role: OrchestratorRole = "senior";
    try {
      const parsed = JSON.parse(ctoPlanOutput);
      const suggested = String(parsed.role_recomendado || "").toLowerCase();
      if (["senior", "fullstack", "pleno", "security"].includes(suggested)) {
        role = suggested as OrchestratorRole;
      }
    } catch { /* usa senior como fallback */ }

    // Monta prompt de correção com contexto do CTO
    const correctionContext = ctoPlanOutput.slice(0, 2000);
    const correctionPrompt = [
      `[CORREÇÃO AUTORIZADA PELO CTO]`,
      `Tarefa: corrigir os problemas identificados pelo Reviewer na entrega anterior.`,
      "",
      "Plano de correção do CTO:",
      correctionContext,
      "",
      "Instruções:",
      "- Corrija apenas o que o CTO especificou.",
      "- Não remova funcionalidades que estavam corretas.",
      "- Não altere arquivos fora da lista permitida.",
      "- Após corrigir, o QA e o Reviewer serão executados novamente."
    ].join("\n");

    return this.taskStore.create({
      parentTaskId: reviewerTask.parentTaskId,
      projectPath: reviewerTask.projectPath,
      title: `Correção: ${reviewerTask.objective.slice(0, 70)}`,
      objective: reviewerTask.objective,
      taskType: reviewerTask.taskType === "review" ? "debugging" : reviewerTask.taskType,
      role,
      provider: settings.provider,
      model: settings.model,
      status: "draft",
      priority: reviewerTask.priority,
      allowedFiles: reviewerTask.allowedFiles,
      blockedFiles: reviewerTask.blockedFiles,
      dependencies: [correctionPlanTask.id],
      prompt: correctionPrompt,
      acceptanceCriteria: ["Corrigir todos os achados do Reviewer.", "Não quebrar funcionalidades existentes."],
      requiresPremiumReview: false
    });
  }

  private getCeoTask(planId: string): OrchestratorTask | undefined {
    return this.getPlanTasks(planId).find((task) => task.role === "ceo" && task.taskType === "planning");
  }

  private audit(scope: "system" | "project" | "task" | "run" | "approval" | "benchmark", event: string, details: AuditDetails) {
    this.database.migrate();
    this.database.open().prepare(`
      INSERT INTO audit_logs (id, scope, event, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(randomUUID(), scope, event, JSON.stringify(details), new Date().toISOString());
  }
}
