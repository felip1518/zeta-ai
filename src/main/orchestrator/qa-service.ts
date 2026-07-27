import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { AppSettings, ToolEvent } from "../types";
import type { PermissionResolver, ToolEventEmitter } from "../services/grpc-client";
import { classifyPermissionRisk } from "../services/permission-rules";
import { maskSensitiveText } from "../services/security-utils";
import type { DispatchResult } from "./dispatcher";
import { RunStore } from "./run-store";
import { TaskStore } from "./task-store";
import type { OrchestratorTask } from "./types";

const OUTPUT_LIMIT = 12000;
const COMMAND_TIMEOUT_MS = 5 * 60 * 1000;
const TRUSTED_SCRIPT_ORDER = ["build", "typecheck", "test", "lint"];

export type QaCommandPlan = {
  command: string;
  scriptName?: string;
  source: "package.json" | "stack";
  executable: boolean;
  requiresApproval: boolean;
  reason: string;
};

type PackageInfo = {
  name?: string;
  scripts: Record<string, string>;
};

type CommandResult = {
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
};

function nowIso() {
  return new Date().toISOString();
}

function appendLimited(current: string, chunk: Buffer | string) {
  const next = current + maskSensitiveText(chunk.toString());
  return next.length > OUTPUT_LIMIT ? next.slice(next.length - OUTPUT_LIMIT) : next;
}

function parsePackageJson(projectPath: string): PackageInfo {
  const packagePath = path.join(projectPath, "package.json");
  if (!fs.existsSync(packagePath)) return { scripts: {} };

  const parsed = JSON.parse(fs.readFileSync(packagePath, "utf8")) as {
    name?: unknown;
    scripts?: unknown;
  };

  const scripts: Record<string, string> = {};
  if (parsed.scripts && typeof parsed.scripts === "object" && !Array.isArray(parsed.scripts)) {
    for (const [key, value] of Object.entries(parsed.scripts)) {
      if (typeof value === "string") scripts[key] = value;
    }
  }

  return {
    name: typeof parsed.name === "string" ? parsed.name : undefined,
    scripts
  };
}

function approvalAccepted(reply: string) {
  const normalized = reply.trim().toLowerCase().replace(/^always:/, "");
  return normalized === "y" || normalized === "yes" || normalized === "s" || normalized === "sim" || normalized === "allow";
}

export class QaService {
  constructor(
    private readonly taskStore = new TaskStore(),
    private readonly runStore = new RunStore()
  ) {}

  detect(projectPath: string, stack: string[] = []): QaCommandPlan[] {
    const packageInfo = parsePackageJson(projectPath);
    const isZetaAi = packageInfo.name === "zeta-ai-desktop";
    const scriptNames = isZetaAi ? ["build"] : TRUSTED_SCRIPT_ORDER;
    const commands = scriptNames
      .filter((scriptName) => Boolean(packageInfo.scripts[scriptName]))
      .map((scriptName) => ({
        command: `npm run ${scriptName}`,
        scriptName,
        source: "package.json" as const,
        executable: true,
        requiresApproval: true,
        reason: `Script "${scriptName}" detectado no package.json.`
      }));

    if (commands.length > 0) return commands;

    const lowerStack = stack.map((item) => item.toLowerCase());
    if (lowerStack.some((item) => item.includes("node") || item.includes("typescript") || item.includes("react"))) {
      return [
        {
          command: "npm run build",
          source: "stack",
          executable: false,
          requiresApproval: true,
          reason: "Sugestao baseada na stack. Nao foi detectado script build no package.json."
        }
      ];
    }

    return [];
  }

  async runTask(
    taskId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter,
    _openClaudePath?: string
  ): Promise<DispatchResult> {
    const task = this.taskStore.updateStatus(taskId, "queued");
    if (!task) return { ok: false, taskId, message: "Tarefa nao encontrada." };

    const run = this.runStore.create({
      taskId,
      provider: "local",
      model: "qa-service"
    });

    try {
      this.taskStore.updateStatus(task.id, "running");
      this.runStore.addMessage({ runId: run.id, role: "user", content: task.prompt || task.objective });

      const commands = this.detect(task.projectPath, this.stackHints(task));
      this.runStore.addMessage({
        runId: run.id,
        role: "tool",
        content: JSON.stringify({ projectPath: task.projectPath, commands }, null, 2)
      });

      const command = commands.find((item) => item.executable);
      if (!command) {
        const message = commands.length
          ? "QA encontrou apenas sugestoes nao executaveis. Nenhum comando foi rodado."
          : "QA nao encontrou comando conhecido para executar.";
        const details = JSON.stringify({
          projectPath: task.projectPath,
          commands,
          decision: "Sem comando confiavel detectado; QA registrado como validacao manual pendente."
        }, null, 2);
        this.recordToolEvent(run.id, task.id, "info", "qa.detect", "success", "QA sem comando executavel", message, details, emitToolEvent);
        this.runStore.addMessage({ runId: run.id, role: "assistant", content: message });
        this.runStore.complete(run.id);
        this.taskStore.updateStatus(task.id, "completed");
        return { ok: true, taskId: task.id, runId: run.id, message };
      }

      const approved = await this.ensureApproved(command, task, run.id, settings, askPermission, emitToolEvent);
      if (!approved) {
        const message = `Comando QA negado: ${command.command}`;
        this.recordToolEvent(run.id, task.id, "permission", "qa.command", "permission", "Permissao negada", message, command.command, emitToolEvent);
        this.runStore.fail(run.id, message);
        this.taskStore.updateStatus(task.id, "blocked");
        return { ok: false, taskId: task.id, runId: run.id, message };
      }

      this.recordToolEvent(run.id, task.id, "tool_start", "qa.command", "running", "Executando QA", command.command, undefined, emitToolEvent);
      const result = await this.executeCommand(command.scriptName || "", task.projectPath);
      const output = this.formatCommandOutput(command.command, result);
      this.runStore.addMessage({ runId: run.id, role: "tool", content: output });

      if (result.exitCode !== 0 || result.timedOut) {
        const message = result.timedOut
          ? `QA excedeu timeout: ${command.command}`
          : `QA falhou com exit code ${result.exitCode}: ${command.command}`;
        this.recordToolEvent(run.id, task.id, "tool_result", "qa.command", "error", "QA falhou", message, output, emitToolEvent);
        this.runStore.fail(run.id, message);
        this.taskStore.update(task.id, { status: "failed", failedAttempts: task.failedAttempts + 1 });
        return { ok: false, taskId: task.id, runId: run.id, message };
      }

      const message = `QA concluido: ${command.command}`;
      this.recordToolEvent(run.id, task.id, "tool_result", "qa.command", "success", "QA concluido", message, output, emitToolEvent);
      this.runStore.addMessage({ runId: run.id, role: "assistant", content: message });
      this.runStore.complete(run.id);
      this.taskStore.updateStatus(task.id, "completed");
      return { ok: true, taskId: task.id, runId: run.id, message };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao executar QA.";
      this.runStore.fail(run.id, message);
      this.taskStore.update(task.id, { status: "failed", failedAttempts: task.failedAttempts + 1 });
      return { ok: false, taskId: task.id, runId: run.id, message };
    }
  }

  private async ensureApproved(
    command: QaCommandPlan,
    task: OrchestratorTask,
    runId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter
  ) {
    const risk = classifyPermissionRisk(command.command, command.command);
    if (!command.requiresApproval) return true;
    if (settings.permissionMode === "permitir" && risk.level !== "alto") return true;
    if (settings.permissionMode === "negar") return false;
    if (!askPermission) return false;

    this.taskStore.updateStatus(task.id, "waiting_permission");
    this.recordToolEvent(runId, task.id, "permission", "qa.command", "permission", "Permissao QA solicitada", command.command, undefined, emitToolEvent);
    const reply = await askPermission({
      requestId: `qa-${randomUUID()}`,
      promptId: runId,
      question: `Permitir executar QA local?\n${command.command}`,
      type: "QA_COMMAND",
      toolName: "qa.command",
      toolUseId: runId,
      argumentsJson: JSON.stringify({ command: command.command, cwd: task.projectPath }),
      command: command.command,
      workspacePath: task.projectPath,
      canRemember: true,
      signature: command.command,
      risk: risk.level === "baixo"
        ? {
            level: "medio",
            title: "QA local",
            reason: "Executa comando local detectado no package.json.",
            command: command.command,
            canRemember: true
          }
        : risk
    });
    this.taskStore.updateStatus(task.id, "running");
    return approvalAccepted(reply);
  }

  private executeCommand(scriptName: string, cwd: string): Promise<CommandResult> {
    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const child = spawn(`npm run ${scriptName}`, {
        cwd,
        shell: true,
        windowsHide: true,
        env: process.env
      });

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill();
        resolve({ exitCode: null, timedOut: true, stdout, stderr });
      }, COMMAND_TIMEOUT_MS);

      child.stdout?.on("data", (chunk) => {
        stdout = appendLimited(stdout, chunk);
      });
      child.stderr?.on("data", (chunk) => {
        stderr = appendLimited(stderr, chunk);
      });
      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ exitCode: 1, timedOut: false, stdout, stderr: appendLimited(stderr, error.message) });
      });
      child.on("close", (exitCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ exitCode, timedOut: false, stdout, stderr });
      });
    });
  }

  private stackHints(task: OrchestratorTask) {
    const text = `${task.objective}\n${task.prompt}\n${task.acceptanceCriteria.join("\n")}`.toLowerCase();
    return ["node", "typescript", "react", "vite"].filter((item) => text.includes(item));
  }

  private formatCommandOutput(command: string, result: CommandResult) {
    return JSON.stringify({
      command,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      stdout: result.stdout,
      stderr: result.stderr
    }, null, 2);
  }

  private recordToolEvent(
    runId: string,
    taskId: string,
    kind: ToolEvent["kind"],
    toolName: string,
    status: ToolEvent["status"],
    title: string,
    summary?: string,
    details?: string,
    emitToolEvent?: ToolEventEmitter
  ) {
    const event: ToolEvent = {
      id: randomUUID(),
      sessionId: runId,
      kind,
      toolName,
      status,
      title,
      summary,
      details,
      createdAt: nowIso(),
      completedAt: status === "running" || status === "permission" ? undefined : nowIso()
    };
    this.runStore.addToolEvent({
      runId,
      taskId,
      kind,
      toolName,
      status,
      title,
      summary,
      details,
      createdAt: event.createdAt,
      completedAt: event.completedAt
    });
    emitToolEvent?.(event);
  }
}
