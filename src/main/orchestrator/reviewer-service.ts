import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { AppSettings } from "../types";
import type { PermissionResolver, ToolEventEmitter } from "../services/grpc-client";
import { Dispatcher, type DispatchResult } from "./dispatcher";
import { RunStore } from "./run-store";
import { TaskStore } from "./task-store";
import type { OrchestratorTask } from "./types";

const DIFF_LIMIT = 2000000;

type GitDiffResult = {
  ok: boolean;
  diff: string;
  message: string;
  truncated: boolean;
  exitCode: number | null;
};

function nowIso() {
  return new Date().toISOString();
}

function appendLimited(current: string, chunk: Buffer | string) {
  const next = current + chunk.toString();
  if (next.length <= DIFF_LIMIT) return { text: next, truncated: false };
  return { text: next.slice(next.length - DIFF_LIMIT), truncated: true };
}

function safePathspec(value: string) {
  const normalized = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized || normalized.includes("\0")) return "";
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized)) return "";
  if (normalized.split("/").some((part) => part === ".." || part === ".git")) return "";
  return normalized;
}

function hasCriticalFinding(message: string) {
  const hasEvidence = /\barquivo\s*:\s*\S+/i.test(message)
    && /\blinha\s*:\s*(\d+|desconhecida)/i.test(message)
    && /\bmotivo\s*:\s*\S+/i.test(message);
  return /review_status\s*:\s*fail/i.test(message)
    && /\b(critica|critico|critical|p0)\b/i.test(message)
    && hasEvidence;
}

/**
 * Detecta se o reviewer pediu retrabalho (FAIL mas não crítico),
 * ou se o trabalho está incompleto/faltando algo.
 */
function needsRetry(message: string): boolean {
  // REVIEW_STATUS: FAIL sem severidade crítica → precisa refazer
  if (/review_status\s*:\s*fail/i.test(message) && !/\b(critica|critico|critical|p0)\b/i.test(message)) {
    return true;
  }
  // Palavras-chave que indicam trabalho incompleto
  if (/\b(incompleto|incompleta|faltando|falta implementar|nao implementou|nao foi feito|ausente|missing|incomplete)\b/i.test(message)) {
    return true;
  }
  return false;
}

/**
 * Extrai feedback acionável da resposta do reviewer para o agente implementador.
 */
function extractRetryFeedback(message: string): string {
  // Tenta extrair a seção de achados do reviewer
  const findingsMatch = message.match(/ACHADOS:([\s\S]*?)(?:RISCO_RESIDUAL|$)/i);
  if (findingsMatch && findingsMatch[1].trim()) {
    return [
      "[FEEDBACK DO REVIEWER — CORRIJA ANTES DE REENVIAR]",
      "Os seguintes problemas foram encontrados na sua entrega anterior:",
      findingsMatch[1].trim(),
      "",
      "Instruções:",
      "- Corrija cada achado listado acima.",
      "- Não remova funcionalidades que já estavam corretas.",
      "- Após corrigir, o QA e o Reviewer serão executados novamente.",
      "- Mantenha o mesmo escopo de arquivos permitidos."
    ].join("\n");
  }
  // Fallback: usa a resposta inteira como feedback
  return [
    "[FEEDBACK DO REVIEWER — CORRIJA ANTES DE REENVIAR]",
    "O revisor encontrou problemas na sua entrega:",
    message.slice(0, 2000),
    "",
    "Corrija os problemas e reenvie."
  ].join("\n");
}

export class ReviewerService {
  constructor(
    private readonly taskStore = new TaskStore(),
    private readonly runStore = new RunStore(),
    private readonly dispatcher = new Dispatcher(taskStore, runStore)
  ) {}

  /**
   * Expande os arquivos de review com os arquivos realmente alterados
   * pelas tarefas de implementação (dependências). Corrige o problema
   * em que o reviewer revisava apenas os arquivos previstos, mas a
   * implementação criou/alterou arquivos novos.
   */
  private expandReviewFiles(task: OrchestratorTask): string[] {
    const dependencyFiles = task.dependencies
      .map((depId) => this.taskStore.get(depId))
      .filter((dep): dep is NonNullable<typeof dep> => Boolean(dep))
      .flatMap((dep) => {
        // Prefer files actually changed during execution; fall back to planned scope
        if (dep.changedFiles && dep.changedFiles.length > 0) return dep.changedFiles;
        return dep.allowedFiles || [];
      });

    return Array.from(new Set([...task.allowedFiles, ...dependencyFiles].map((f) => f.trim()).filter(Boolean)));
  }

  async runTask(
    taskId: string,
    settings: AppSettings,
    askPermission?: PermissionResolver,
    emitToolEvent?: ToolEventEmitter,
    openClaudePath?: string
  ): Promise<DispatchResult> {
    const task = this.taskStore.get(taskId);
    if (!task) return { ok: false, taskId, message: "Tarefa nao encontrada." };

    // Expande allowedFiles com arquivos alterados das dependências
    const expandedFiles = this.expandReviewFiles(task);
    const reviewTask = expandedFiles.length !== task.allowedFiles.length
      ? { ...task, allowedFiles: expandedFiles }
      : task;

    const diffResult = await this.collectDiff(reviewTask);
    if (!diffResult.ok) return this.failBeforeDispatch(task, diffResult.message);

    const prompt = this.createReviewPrompt(reviewTask, diffResult);
    this.taskStore.update(task.id, { prompt, status: "draft" });

    const result = await this.dispatcher.enqueue(task.id, settings, askPermission, emitToolEvent, openClaudePath);
    if (!result.runId) return result;

    this.runStore.addMessage({
      runId: result.runId,
      role: "tool",
      content: JSON.stringify({
        diffCollected: true,
        truncated: diffResult.truncated,
        bytes: diffResult.diff.length,
        message: diffResult.message
      }, null, 2)
    });

    if (!result.ok) return result;

    // Achado crítico → bloqueia entrega (comportamento existente)
    if (hasCriticalFinding(result.message)) {
      const message = "Reviewer encontrou achado critico. Tarefa voltou para correcao.";
      this.returnImplementationTaskToCorrection(task);
      this.runStore.addToolEvent({
        runId: result.runId,
        taskId: task.id,
        kind: "tool_result",
        toolName: "reviewer.findings",
        status: "error",
        title: "Achado critico",
        summary: message,
        details: result.message,
        completedAt: nowIso()
      });
      this.runStore.fail(result.runId, message);
      this.taskStore.update(task.id, { status: "failed", failedAttempts: task.failedAttempts + 1 });
      return { ok: false, taskId: task.id, runId: result.runId, message };
    }

    // Trabalho incompleto/errado → encaminha ao CTO para avaliação de correção
    if (needsRetry(result.message)) {
      const findings = extractRetryFeedback(result.message);
      this.runStore.addToolEvent({
        runId: result.runId,
        taskId: task.id,
        kind: "tool_result",
        toolName: "reviewer.findings",
        status: "error",
        title: "Revisao encaminhada ao CTO",
        summary: "Reviewer encontrou problemas. CTO irá avaliar e criar plano de correção direcionado.",
        details: result.message,
        completedAt: nowIso()
      });
      this.runStore.addMessage({ runId: result.runId, role: "tool", content: `[CTO_CORRECTION_NEEDED] ${findings.slice(0, 500)}` });
      this.taskStore.updateStatus(task.id, "reviewing");
      return {
        ok: false,
        taskId: task.id,
        runId: result.runId,
        message: "Reviewer solicitou avaliação do CTO para plano de correção.",
        needsCtoCorrection: true,
        reviewerFindings: findings
      };
    }

    const residualRisk = "Reviewer nao encontrou achado critico. Risco residual registrado no run.";
    this.runStore.addToolEvent({
      runId: result.runId,
      taskId: task.id,
      kind: "info",
      toolName: "reviewer.findings",
      status: "success",
      title: "Review aprovado",
      summary: residualRisk,
      details: result.message,
      completedAt: nowIso()
    });
    this.runStore.addMessage({ runId: result.runId, role: "tool", content: residualRisk });
    return result;
  }

  private collectDiff(task: OrchestratorTask): Promise<GitDiffResult> {
    return new Promise((resolve) => {
      const pathspecs = task.allowedFiles.map(safePathspec).filter(Boolean);
      // git diff HEAD garante comparacao contra o ultimo commit,
      // evitando que pathspecs de arquivos caiam em --no-index mode
      const args = ["diff", "HEAD", "--no-ext-diff", "--", ...pathspecs];
      let stdout = "";
      let stderr = "";
      let truncated = false;

      const child = spawn("git", args, {
        cwd: task.projectPath,
        shell: false,
        windowsHide: true,
        env: process.env
      });

      child.stdout?.on("data", (chunk) => {
        const next = appendLimited(stdout, chunk);
        stdout = next.text;
        truncated = truncated || next.truncated;
      });
      child.stderr?.on("data", (chunk) => {
        const next = appendLimited(stderr, chunk);
        stderr = next.text;
        truncated = truncated || next.truncated;
      });
      child.on("error", (error) => {
        resolve(this.collectSnapshot(task, `git diff indisponivel: ${error.message}`));
      });
      child.on("close", (exitCode) => {
        if (exitCode !== 0) {
          // Qualquer falha do git diff → fallback para snapshot de arquivos.
          // Nao importa o motivo: sem repo, sem commits, pathspec invalido, etc.
          const reason = stderr.trim() || `git diff falhou com exit code ${exitCode}.`;
          resolve(this.collectSnapshot(task, reason));
          return;
        }

        resolve({
          ok: true,
          diff: stdout.trim() || "Nenhum diff detectado.",
          message: stdout.trim() ? "git diff coletado." : "Nenhum diff detectado.",
          truncated,
          exitCode
        });
      });
    });
  }

  private collectSnapshot(task: OrchestratorTask, reason: string): GitDiffResult {
    const files = this.snapshotFiles(task);
    const chunks = [`Snapshot direto de arquivos (sem Git). Motivo: ${reason}`];
    let truncated = false;

    // Budget por arquivo: divide o limite total igualmente entre os arquivos,
    // com mínimo de 4KB por arquivo para que arquivos grandes sejam truncados
    // mas nunca completamente ignorados.
    const perFileBudget = Math.max(4000, Math.floor(DIFF_LIMIT / Math.max(files.length, 1)));

    for (const file of files) {
      const fullPath = path.join(task.projectPath, file);
      try {
        const raw = fs.readFileSync(fullPath, "utf8");
        const content = raw.length > perFileBudget
          ? raw.slice(0, perFileBudget) + `
... [truncado: ${raw.length} chars total, exibindo ${perFileBudget}]`
          : raw;
        chunks.push(`\n--- ${file}\n${content}`);
      } catch (error) {
        chunks.push(`\n--- ${file}\n[falha ao ler: ${error instanceof Error ? error.message : "erro desconhecido"}]`);
      }
      if (chunks.join("\n").length > DIFF_LIMIT) {
        truncated = true;
        break;
      }
    }

    const diff = chunks.join("\n").slice(0, DIFF_LIMIT);
    return {
      ok: true,
      diff: diff || "Nenhum arquivo textual encontrado para snapshot.",
      message: files.length > 0 ? "Snapshot de arquivos coletado sem Git." : "Projeto sem arquivo textual detectado.",
      truncated,
      exitCode: null
    };
  }

  private snapshotFiles(task: OrchestratorTask) {
    const explicit = task.allowedFiles.map(safePathspec).filter(Boolean);
    const candidates = explicit.length > 0 ? explicit : this.walkProjectFiles(task.projectPath, task.blockedFiles);
    return candidates
      .filter((file) => /\.(html|css|js|jsx|ts|tsx|json|md|txt|py|php|vue|svelte)$/i.test(file))
      .slice(0, 50);
  }

  private walkProjectFiles(projectPath: string, blockedFiles: string[]) {
    const blocked = new Set(["node_modules", "dist", "release", ".git", ...blockedFiles.map(safePathspec).filter(Boolean)]);
    const found: string[] = [];

    const walk = (relativeDir: string) => {
      if (found.length >= 80) return;
      const absoluteDir = path.join(projectPath, relativeDir);
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (found.length >= 80) break;
        const relative = path.posix.join(relativeDir.replace(/\\/g, "/"), entry.name).replace(/^\//, "");
        if (blocked.has(entry.name) || blocked.has(relative)) continue;
        if (entry.isDirectory()) {
          walk(relative);
        } else if (entry.isFile()) {
          found.push(relative);
        }
      }
    };

    walk("");
    return found;
  }

  private createReviewPrompt(task: OrchestratorTask, diffResult: GitDiffResult) {
    return [
      "[REVIEWER ZETA AI]",
      "Revise somente o diff coletado. Nao invente arquivo, linha, teste, funcao ou comportamento.",
      "Aponte arquivo e motivo em todo achado.",
      "Se encontrar achado critico, use REVIEW_STATUS: FAIL e severidade: critica.",
      "Se nao houver achado critico, use REVIEW_STATUS: PASS e registre risco residual.",
      "",
      `Projeto: ${task.projectPath}`,
      `Objetivo: ${task.objective}`,
      `Criterios de aceite: ${task.acceptanceCriteria.join("; ") || "nao informado"}`,
      `Diff truncado: ${diffResult.truncated ? "sim" : "nao"}`,
      "",
      "Formato obrigatorio:",
      "REVIEW_STATUS: PASS|FAIL",
      "ACHADOS:",
      "- severidade: critica|alta|media|baixa",
      "  arquivo: caminho",
      "  linha: numero ou desconhecida",
      "  motivo: motivo tecnico",
      "RISCO_RESIDUAL: texto curto",
      "",
      "Diff:",
      "```diff",
      diffResult.diff,
      "```"
    ].join("\n");
  }

  private failBeforeDispatch(task: OrchestratorTask, rawMessage: string): DispatchResult {
    const message = rawMessage.length > 800 ? `Falha ao coletar diff. ${rawMessage.slice(0, 780)}...` : rawMessage;
    const run = this.runStore.create({
      taskId: task.id,
      provider: "local",
      model: "reviewer-service"
    });
    this.runStore.addMessage({ runId: run.id, role: "tool", content: message });
    this.runStore.addToolEvent({
      runId: run.id,
      taskId: task.id,
      kind: "tool_result",
      toolName: "git.diff",
      status: "error",
      title: "Falha ao coletar diff",
      summary: message,
      completedAt: nowIso()
    });
    this.runStore.fail(run.id, message);
    this.taskStore.update(task.id, { status: "failed", failedAttempts: task.failedAttempts + 1 });
    return { ok: false, taskId: task.id, runId: run.id, message };
  }

  private returnImplementationTaskToCorrection(reviewTask: OrchestratorTask) {
    for (const dependencyId of reviewTask.dependencies) {
      const dependency = this.taskStore.get(dependencyId);
      if (!dependency || dependency.taskType === "qa") continue;
      this.taskStore.update(dependency.id, {
        status: "failed",
        failedAttempts: dependency.failedAttempts + 1
      });
      return;
    }
  }

  /**
   * Marca a tarefa de implementação para retrabalho e anexa o feedback
   * do reviewer ao prompt da tarefa, para que o agente saiba o que corrigir.
   */
  private returnImplementationTaskToCorrectionWithFeedback(reviewTask: OrchestratorTask, feedback: string) {
    for (const dependencyId of reviewTask.dependencies) {
      const dependency = this.taskStore.get(dependencyId);
      if (!dependency || dependency.taskType === "qa") continue;

      // Anexa feedback ao prompt existente
      const currentPrompt = dependency.prompt || "";
      const newPrompt = `${currentPrompt}\n\n${feedback}`;

      this.taskStore.update(dependency.id, {
        status: "draft",  // volta para rascunho para ser reenfileirado
        prompt: newPrompt,
        failedAttempts: dependency.failedAttempts + 1
      });
      return;
    }
  }
}
