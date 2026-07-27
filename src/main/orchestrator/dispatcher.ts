import type { AppSettings, ToolEvent } from "../types";
import { OpenClaudeGrpcClient, type PermissionResolver, type SendMessagePayload, type SendMessageResult, type ToolEventEmitter, type ToolPermissionPolicy } from "../services/grpc-client";
import type { OpenClaudeRuntimeManager } from "../services/openclaude-runtime-manager";
import { RunStore } from "./run-store";
import { TaskStore } from "./task-store";
import { createTaskPrompt } from "./prompts";
import type { OrchestratorRun, OrchestratorTask } from "./types";

export type DispatchResult = {
  ok: boolean;
  message: string;
  taskId: string;
  runId?: string;
  runtimeTarget?: string;
  runtimeProvider?: string;
  /** Sinaliza que o Reviewer encontrou problemas e o CTO deve avaliar a correção. */
  needsCtoCorrection?: boolean;
  /** Achados do Reviewer extraídos para o CTO usar no plano de correção. */
  reviewerFindings?: string;
};

type DispatcherGrpcClient = {
  sendMessage: (
    payload: SendMessagePayload,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ) => Promise<SendMessageResult>;
};

type DispatchJob = {
  taskId: string;
  settings: AppSettings;
  openClaudePath?: string;
  askPermission?: PermissionResolver;
  emitToolEvent?: ToolEventEmitter;
  resolve: (result: DispatchResult) => void;
};

type CurrentDispatch = {
  taskId: string;
  runId?: string;
  runtimeKey?: string;
  controller: AbortController;
};

function isProviderFailureMessage(message: string) {
  return /^API Error:/i.test(message.trim())
    || /\brate limit exceeded\b/i.test(message)
    || /\bfree-models-per-day\b/i.test(message)
    || /\binsufficient credits\b/i.test(message)
    || /\binvalid api key\b/i.test(message);
}

function isReadOnlyPlanningTask(task: OrchestratorTask) {
  return task.role === "cto" && task.taskType === "planning";
}

function permissionPolicyForTask(task: OrchestratorTask): ToolPermissionPolicy | undefined {
  if (!isReadOnlyPlanningTask(task)) return undefined;
  return {
    denyToolNames: ["Write", "Edit", "MultiEdit", "NotebookEdit", "Agent"],
    denyCommandIncludes: [
      ">",
      ">>",
      " set-content ",
      " add-content ",
      " out-file ",
      " new-item ",
      " remove-item ",
      " move-item ",
      " copy-item ",
      " rm ",
      " del ",
      " mkdir ",
      " touch ",
      " tee "
    ],
    denyMessage: "Tarefa de planejamento/CTO e benchmark sao read-only. Escrita deve ser feita apenas por tarefa de implementacao."
  };
}

export class Dispatcher {
  private readonly queue: DispatchJob[] = [];
  private readonly current = new Map<string, CurrentDispatch>();
  private draining = false;

  constructor(
    private readonly taskStore = new TaskStore(),
    private readonly runStore = new RunStore(),
    private readonly grpcClient: DispatcherGrpcClient = new OpenClaudeGrpcClient(),
    private readonly maxConcurrency = 2,
    private readonly maxPerRuntime = 1,
    private runtimeManager?: OpenClaudeRuntimeManager
  ) {}

  /** Injects (or replaces) the RuntimeManager after construction. */
  setRuntimeManager(manager: OpenClaudeRuntimeManager): void {
    this.runtimeManager = manager;
  }

  enqueue(
    taskId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter,
    openClaudePath?: string
  ): Promise<DispatchResult> {
    return new Promise((resolve) => {
      if (this.current.has(taskId) || this.queue.some((job) => job.taskId === taskId)) {
        resolve({ ok: false, taskId, message: "Tarefa já está na fila ou em execução." });
        return;
      }

      const task = this.taskStore.updateStatus(taskId, "queued");
      if (!task) {
        resolve({ ok: false, taskId, message: "Tarefa não encontrada." });
        return;
      }

      this.queue.push({ taskId, settings, openClaudePath, askPermission, emitToolEvent, resolve });
      void this.drain();
    });
  }

  cancel(taskId: string): DispatchResult {
    const queuedIndex = this.queue.findIndex((job) => job.taskId === taskId);
    if (queuedIndex >= 0) {
      const [job] = this.queue.splice(queuedIndex, 1);
      this.taskStore.updateStatus(taskId, "cancelled");
      const result = { ok: true, taskId, message: "Tarefa cancelada antes da execução." };
      job.resolve(result);
      return result;
    }

    const running = this.getRunningDispatch(taskId);
    if (running) {
      running.controller.abort();
      this.taskStore.updateStatus(running.taskId, "cancelled");
      return { ok: true, taskId: running.taskId, runId: running.runId, message: "Cancelamento solicitado." };
    }

    return { ok: false, taskId, message: "Tarefa não está na fila nem em execução." };
  }

  status() {
    const running = Array.from(this.current.values());
    return {
      runningTaskId: running[0]?.taskId,
      runningRunId: running[0]?.runId,
      runningTaskIds: running.map((item) => item.taskId),
      runningRunIds: running.map((item) => item.runId).filter(Boolean),
      queuedTaskIds: this.queue.map((job) => job.taskId)
    };
  }

  private countRunningByRuntime(runtimeKey: string): number {
    let count = 0;
    for (const item of this.current.values()) {
      if (item.runtimeKey === runtimeKey) count++;
    }
    return count;
  }

  private async drain() {
    if (this.draining) return;
    this.draining = true;

    try {
      while (this.queue.length > 0 && this.current.size < this.maxConcurrency) {
        // Encontra o próximo job que não excede limite por runtime
        let jobIndex = -1;
        for (let i = 0; i < this.queue.length; i++) {
          const job = this.queue[i];
          const task = this.taskStore.get(job.taskId);
          if (!task) {
            // Tarefa inválida — remove da fila
            const removed = this.queue.splice(i, 1)[0];
            removed.resolve({ ok: false, taskId: removed.taskId, message: "Tarefa não encontrada." });
            i--;
            continue;
          }

          // Se não tem runtime manager, não há limite por runtime
          if (!this.runtimeManager) {
            jobIndex = i;
            break;
          }

          // Calcula runtime key para verificar limite
          const effectiveProvider = task.provider || job.settings.provider;
          const apiKey = job.settings.providerApiKeys?.[effectiveProvider as keyof typeof job.settings.providerApiKeys]
            ?? job.settings.apiKey;
          const runtimeKey = `${effectiveProvider}::${job.settings.baseUrl || ""}::${apiKey ? "keyed" : "no-key"}`;

          if (this.countRunningByRuntime(runtimeKey) < this.maxPerRuntime) {
            jobIndex = i;
            break;
          }
        }

        if (jobIndex < 0) break; // Todos os jobs restantes excedem limite por runtime

        const job = this.queue.splice(jobIndex, 1)[0];
        void this.execute(job).then((result) => {
          job.resolve(result);
        }).finally(() => {
          void this.drain();
        });
      }
    } finally {
      this.draining = false;
    }
  }

  private async execute(job: DispatchJob): Promise<DispatchResult> {
    const controller = new AbortController();
    const initialDispatch: CurrentDispatch = { taskId: job.taskId, controller };
    this.current.set(job.taskId, initialDispatch);

    try {
      const task = this.taskStore.get(job.taskId);
      if (!task) return { ok: false, taskId: job.taskId, message: "Tarefa não encontrada." };
      if (task.status === "cancelled") return { ok: true, taskId: task.id, message: "Tarefa já estava cancelada." };

      this.taskStore.updateStatus(task.id, "running");
      const run = this.createRun(task, job.settings);

      // ── Resolve runtime ──────────────────────────────────────────
      let target = job.settings.grpcTarget;
      let runtimeKey: string | undefined;

      if (this.runtimeManager && job.openClaudePath) {
        const effectiveProvider = (task.provider || job.settings.provider) as import("../types").ProviderId;
        const apiKey = job.settings.providerApiKeys?.[effectiveProvider]
          ?? job.settings.apiKey;

        try {
          const runtime = await this.runtimeManager.ensureRuntime(job.openClaudePath, {
            provider: effectiveProvider,
            model: task.model || job.settings.model,
            // NÃO passa baseUrl global — cada provider tem seu default em buildRuntimeEnv
            apiKey: apiKey || "",
            thinkingLevel: job.settings.thinkingLevel,
          });
          target = runtime.target;
          runtimeKey = runtime.key;
        } catch (err) {
          this.runStore.fail(run.id, `Falha ao iniciar runtime para ${effectiveProvider}: ${err instanceof Error ? err.message : String(err)}`);
          this.taskStore.updateStatus(task.id, "failed");
          return { ok: false, taskId: task.id, runId: run.id, message: `Runtime indisponível para provider ${effectiveProvider}.` };
        }
      }

      // Atualiza current com runtimeKey para controle de concorrência
      const current = this.current.get(job.taskId);
      if (current) {
        current.runId = run.id;
        current.runtimeKey = runtimeKey;
      }

      const prompt = task.prompt.trim() || createTaskPrompt(task);
      this.runStore.addMessage({ runId: run.id, role: "user", content: prompt });

      const rawResult = await this.grpcClient.sendMessage(
        {
          text: prompt,
          workspacePath: task.projectPath || job.settings.workspacePath,
          protoPath: job.settings.protoPath,
          target,
          sessionId: run.id,
          model: run.model,
          sendModelOverGrpc: true,
          permissionMode: job.settings.permissionMode,
          permissionPolicy: permissionPolicyForTask(task),
          signal: controller.signal
        },
        job.askPermission,
        (event) => this.recordToolEvent(run.id, task.id, event, job.emitToolEvent)
      );
      const result = {
        ...rawResult,
        ok: rawResult.ok && !isProviderFailureMessage(rawResult.message)
      };

      if (controller.signal.aborted) {
        this.runStore.cancel(run.id);
        this.taskStore.updateStatus(task.id, "cancelled");
        this.runStore.addMessage({ runId: run.id, role: "assistant", content: "Execução cancelada." });
        return { ok: true, taskId: task.id, runId: run.id, message: "Tarefa cancelada." };
      }

      this.runStore.addMessage({ runId: run.id, role: "assistant", content: result.message });

      if (!result.ok) {
        this.runStore.fail(run.id, result.message, {
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens
        });
        this.taskStore.update(task.id, { status: "failed", failedAttempts: task.failedAttempts + 1 });
        return { ok: false, taskId: task.id, runId: run.id, message: result.message };
      }

      this.runStore.complete(run.id, {
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens
      });
      this.taskStore.updateStatus(task.id, "completed");
      return {
        ok: true,
        taskId: task.id,
        runId: run.id,
        message: result.message,
        runtimeTarget: target,
        runtimeProvider: task.provider || job.settings.provider
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao executar tarefa.";
      const runId = this.current.get(job.taskId)?.runId;
      if (runId) this.runStore.fail(runId, message);
      this.taskStore.updateStatus(job.taskId, controller.signal.aborted ? "cancelled" : "failed");
      return { ok: false, taskId: job.taskId, runId, message };
    } finally {
      this.current.delete(job.taskId);
    }
  }

  private getRunningDispatch(taskIdOrRunId: string) {
    return Array.from(this.current.values()).find((item) => item.taskId === taskIdOrRunId || item.runId === taskIdOrRunId);
  }

  private createRun(task: OrchestratorTask, settings: AppSettings): OrchestratorRun {
    return this.runStore.create({
      taskId: task.id,
      provider: task.provider || settings.provider,
      model: task.model || settings.model
    });
  }

  private recordToolEvent(runId: string, taskId: string, event: ToolEvent, emitToolEvent?: ToolEventEmitter) {
    this.runStore.addToolEvent({
      runId,
      taskId,
      kind: event.kind,
      toolName: event.toolName,
      status: event.status,
      title: event.title,
      summary: event.summary,
      details: event.details,
      createdAt: event.createdAt,
      completedAt: event.completedAt
    });
    emitToolEvent?.(event);
  }
}
