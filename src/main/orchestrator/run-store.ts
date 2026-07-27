import { randomUUID } from "node:crypto";
import { maskSensitiveText } from "../services/security-utils";
import { OrchestratorDatabase } from "./database";
import { UsageStore } from "./usage-store";
import type {
  OrchestratorRun,
  OrchestratorRunMessage,
  OrchestratorRunStatus,
  OrchestratorToolEvent
} from "./types";

type RunRow = {
  id: string;
  task_id: string;
  agent_id: string | null;
  provider: string;
  model: string;
  status: OrchestratorRunStatus;
  started_at: string;
  finished_at: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  cost_estimate: number | null;
  error_message: string | null;
};

type RunMessageRow = {
  id: string;
  run_id: string;
  role: OrchestratorRunMessage["role"];
  content: string;
  created_at: string;
};

type ToolEventRow = {
  id: string;
  run_id: string | null;
  task_id: string | null;
  kind: OrchestratorToolEvent["kind"];
  tool_name: string;
  status: OrchestratorToolEvent["status"];
  title: string;
  summary: string | null;
  details: string | null;
  created_at: string;
  completed_at: string | null;
};

export type CreateRunInput = {
  taskId: string;
  agentId?: string;
  provider: string;
  model: string;
  status?: OrchestratorRunStatus;
};

export type FinishRunInput = {
  promptTokens?: number;
  completionTokens?: number;
  costEstimate?: number;
  errorMessage?: string;
};

function nowIso() {
  return new Date().toISOString();
}

function rowToRun(row: RunRow): OrchestratorRun {
  return {
    id: row.id,
    taskId: row.task_id,
    agentId: row.agent_id || undefined,
    provider: row.provider,
    model: row.model,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at || undefined,
    promptTokens: row.prompt_tokens ?? undefined,
    completionTokens: row.completion_tokens ?? undefined,
    costEstimate: row.cost_estimate ?? undefined,
    errorMessage: row.error_message || undefined
  };
}

function rowToMessage(row: RunMessageRow): OrchestratorRunMessage {
  return {
    id: row.id,
    runId: row.run_id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at
  };
}

function rowToToolEvent(row: ToolEventRow): OrchestratorToolEvent {
  return {
    id: row.id,
    runId: row.run_id || undefined,
    taskId: row.task_id || undefined,
    kind: row.kind,
    toolName: row.tool_name,
    status: row.status,
    title: row.title,
    summary: row.summary || undefined,
    details: row.details || undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at || undefined
  };
}

export class RunStore {
  private readonly usageStore: UsageStore;

  constructor(private readonly database = new OrchestratorDatabase()) {
    this.usageStore = new UsageStore(database);
  }

  create(input: CreateRunInput): OrchestratorRun {
    this.database.migrate();
    const id = randomUUID();
    const at = nowIso();
    this.database.open().prepare(`
      INSERT INTO runs (id, task_id, agent_id, provider, model, status, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.taskId, input.agentId || null, input.provider, input.model, input.status || "running", at);
    const created = this.get(id);
    if (!created) throw new Error("Falha ao recuperar run criada.");
    return created;
  }

  get(id: string): OrchestratorRun | null {
    this.database.migrate();
    const row = this.database.open().prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
    return row ? rowToRun(row) : null;
  }

  list(taskId?: string): OrchestratorRun[] {
    this.database.migrate();
    const db = this.database.open();
    const rows = taskId
      ? db.prepare("SELECT * FROM runs WHERE task_id = ? ORDER BY started_at DESC").all(taskId)
      : db.prepare("SELECT * FROM runs ORDER BY started_at DESC").all();
    return (rows as RunRow[]).map(rowToRun);
  }

  complete(id: string, input: FinishRunInput = {}) {
    return this.finish(id, "completed", input);
  }

  fail(id: string, errorMessage: string, input: FinishRunInput = {}) {
    return this.finish(id, "failed", { ...input, errorMessage });
  }

  cancel(id: string) {
    return this.finish(id, "cancelled");
  }

  addMessage(input: Omit<OrchestratorRunMessage, "id" | "createdAt"> & { createdAt?: string }): OrchestratorRunMessage {
    this.database.migrate();
    const message: OrchestratorRunMessage = {
      id: randomUUID(),
      runId: input.runId,
      role: input.role,
      content: maskSensitiveText(input.content),
      createdAt: input.createdAt || nowIso()
    };
    this.database.open().prepare(`
      INSERT INTO run_messages (id, run_id, role, content, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(message.id, message.runId, message.role, message.content, message.createdAt);
    return message;
  }

  listMessages(runId: string): OrchestratorRunMessage[] {
    this.database.migrate();
    const rows = this.database.open()
      .prepare("SELECT * FROM run_messages WHERE run_id = ? ORDER BY created_at ASC")
      .all(runId) as RunMessageRow[];
    return rows.map(rowToMessage);
  }

  addToolEvent(input: Omit<OrchestratorToolEvent, "id" | "createdAt"> & { createdAt?: string }): OrchestratorToolEvent {
    this.database.migrate();
    const event: OrchestratorToolEvent = {
      id: randomUUID(),
      runId: input.runId,
      taskId: input.taskId,
      kind: input.kind,
      toolName: input.toolName,
      status: input.status,
      title: input.title,
      summary: input.summary ? maskSensitiveText(input.summary) : undefined,
      details: input.details ? maskSensitiveText(input.details) : undefined,
      createdAt: input.createdAt || nowIso(),
      completedAt: input.completedAt
    };
    this.database.open().prepare(`
      INSERT INTO tool_events (
        id, run_id, task_id, kind, tool_name, status, title, summary, details, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.id,
      event.runId || null,
      event.taskId || null,
      event.kind,
      event.toolName,
      event.status,
      event.title,
      event.summary || null,
      event.details || null,
      event.createdAt,
      event.completedAt || null
    );
    return event;
  }

  listToolEvents(runId: string): OrchestratorToolEvent[] {
    this.database.migrate();
    const rows = this.database.open()
      .prepare("SELECT * FROM tool_events WHERE run_id = ? ORDER BY created_at ASC")
      .all(runId) as ToolEventRow[];
    return rows.map(rowToToolEvent);
  }

  private finish(id: string, status: OrchestratorRunStatus, input: FinishRunInput = {}) {
    this.database.migrate();
    this.database.open().prepare(`
      UPDATE runs SET
        status = ?,
        finished_at = ?,
        prompt_tokens = COALESCE(?, prompt_tokens),
        completion_tokens = COALESCE(?, completion_tokens),
        cost_estimate = COALESCE(?, cost_estimate),
        error_message = COALESCE(?, error_message)
      WHERE id = ?
    `).run(
      status,
      nowIso(),
      input.promptTokens ?? null,
      input.completionTokens ?? null,
      input.costEstimate ?? null,
      input.errorMessage ? maskSensitiveText(input.errorMessage) : null,
      id
    );
    const run = this.get(id);
    this.usageStore.recordRunUsage(id);
    return run;
  }
}
