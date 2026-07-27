import { randomUUID } from "node:crypto";
import { OrchestratorDatabase } from "./database";
import type {
  OrchestratorPriority,
  OrchestratorRole,
  OrchestratorTask,
  OrchestratorTaskStatus,
  OrchestratorTaskType
} from "./types";

type TaskRow = {
  id: string;
  parent_task_id: string | null;
  project_id: string | null;
  project_path: string;
  title: string;
  objective: string;
  task_type: OrchestratorTaskType;
  role: OrchestratorRole;
  provider: string | null;
  model: string | null;
  status: OrchestratorTaskStatus;
  priority: OrchestratorPriority;
  allowed_files_json: string;
  blocked_files_json: string;
  changed_files_json: string;
  prompt: string;
  acceptance_criteria_json: string;
  requires_premium_review: number;
  premium_escalated_reason: string | null;
  failed_attempts: number;
  created_at: string;
  updated_at: string;
};

export type CreateTaskInput = {
  parentTaskId?: string;
  projectId?: string;
  projectPath: string;
  title: string;
  objective: string;
  taskType: OrchestratorTaskType;
  role: OrchestratorRole;
  provider?: string;
  model?: string;
  status?: OrchestratorTaskStatus;
  priority?: OrchestratorPriority;
  allowedFiles?: string[];
  blockedFiles?: string[];
  changedFiles?: string[];
  dependencies?: string[];
  prompt?: string;
  acceptanceCriteria?: string[];
  requiresPremiumReview?: boolean;
  premiumEscalatedReason?: string;
};

export type UpdateTaskInput = Partial<Omit<CreateTaskInput, "dependencies">> & {
  status?: OrchestratorTaskStatus;
  failedAttempts?: number;
};

function nowIso() {
  return new Date().toISOString();
}

function jsonArray(value?: string[] | null) {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

function rowToTask(row: TaskRow, dependencies: string[]): OrchestratorTask {
  return {
    id: row.id,
    parentTaskId: row.parent_task_id || undefined,
    projectId: row.project_id || undefined,
    projectPath: row.project_path,
    title: row.title,
    objective: row.objective,
    taskType: row.task_type,
    role: row.role,
    provider: row.provider || undefined,
    model: row.model || undefined,
    status: row.status,
    priority: row.priority,
    allowedFiles: parseStringArray(row.allowed_files_json),
    blockedFiles: parseStringArray(row.blocked_files_json),
    changedFiles: parseStringArray(row.changed_files_json ?? "[]"),
    dependencies,
    prompt: row.prompt,
    acceptanceCriteria: parseStringArray(row.acceptance_criteria_json),
    requiresPremiumReview: row.requires_premium_review === 1,
    premiumEscalatedReason: row.premium_escalated_reason || undefined,
    failedAttempts: Number(row.failed_attempts || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class TaskStore {
  constructor(private readonly database = new OrchestratorDatabase()) {}

  create(input: CreateTaskInput): OrchestratorTask {
    this.database.migrate();
    const db = this.database.open();
    const at = nowIso();
    const id = randomUUID();

    db.prepare(`
      INSERT INTO tasks (
        id, parent_task_id, project_id, project_path, title, objective, task_type, role, provider, model,
        status, priority, allowed_files_json, blocked_files_json, changed_files_json, prompt, acceptance_criteria_json,
        requires_premium_review, premium_escalated_reason, failed_attempts, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.parentTaskId || null,
      input.projectId || null,
      input.projectPath,
      input.title,
      input.objective,
      input.taskType,
      input.role,
      input.provider || null,
      input.model || null,
      input.status || "draft",
      input.priority || "medium",
      jsonArray(input.allowedFiles),
      jsonArray(input.blockedFiles),
      jsonArray(input.changedFiles),
      input.prompt || "",
      jsonArray(input.acceptanceCriteria),
      input.requiresPremiumReview ? 1 : 0,
      input.premiumEscalatedReason || null,
      0,
      at,
      at
    );

    this.replaceDependencies(id, input.dependencies || []);
    const created = this.get(id);
    if (!created) throw new Error("Falha ao recuperar tarefa criada.");
    return created;
  }

  get(id: string): OrchestratorTask | null {
    this.database.migrate();
    const row = this.database.open().prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow | undefined;
    if (!row) return null;
    return rowToTask(row, this.getDependencies(id));
  }

  list(status?: OrchestratorTaskStatus): OrchestratorTask[] {
    this.database.migrate();
    const db = this.database.open();
    const rows = status
      ? db.prepare("SELECT * FROM tasks WHERE status = ? ORDER BY updated_at DESC").all(status)
      : db.prepare("SELECT * FROM tasks ORDER BY updated_at DESC").all();
    return (rows as TaskRow[]).map((row) => rowToTask(row, this.getDependencies(row.id)));
  }

  update(id: string, patch: UpdateTaskInput): OrchestratorTask | null {
    const current = this.get(id);
    if (!current) return null;

    const next = {
      parentTaskId: patch.parentTaskId ?? current.parentTaskId,
      projectId: patch.projectId ?? current.projectId,
      projectPath: patch.projectPath ?? current.projectPath,
      title: patch.title ?? current.title,
      objective: patch.objective ?? current.objective,
      taskType: patch.taskType ?? current.taskType,
      role: patch.role ?? current.role,
      provider: patch.provider ?? current.provider,
      model: patch.model ?? current.model,
      status: patch.status ?? current.status,
      priority: patch.priority ?? current.priority,
      allowedFiles: patch.allowedFiles ?? current.allowedFiles,
      blockedFiles: patch.blockedFiles ?? current.blockedFiles,
      changedFiles: patch.changedFiles ?? current.changedFiles,
      prompt: patch.prompt ?? current.prompt,
      acceptanceCriteria: patch.acceptanceCriteria ?? current.acceptanceCriteria,
      requiresPremiumReview: patch.requiresPremiumReview ?? current.requiresPremiumReview,
      premiumEscalatedReason: patch.premiumEscalatedReason ?? current.premiumEscalatedReason,
      failedAttempts: patch.failedAttempts ?? current.failedAttempts
    };

    this.database.open().prepare(`
      UPDATE tasks SET
        parent_task_id = ?, project_id = ?, project_path = ?, title = ?, objective = ?, task_type = ?,
        role = ?, provider = ?, model = ?, status = ?, priority = ?, allowed_files_json = ?,
        blocked_files_json = ?, changed_files_json = ?, prompt = ?, acceptance_criteria_json = ?,
        requires_premium_review = ?, premium_escalated_reason = ?, failed_attempts = ?, updated_at = ?
      WHERE id = ?
    `).run(
      next.parentTaskId || null,
      next.projectId || null,
      next.projectPath,
      next.title,
      next.objective,
      next.taskType,
      next.role,
      next.provider || null,
      next.model || null,
      next.status,
      next.priority,
      jsonArray(next.allowedFiles),
      jsonArray(next.blockedFiles),
      jsonArray(next.changedFiles),
      next.prompt,
      jsonArray(next.acceptanceCriteria),
      next.requiresPremiumReview ? 1 : 0,
      next.premiumEscalatedReason || null,
      next.failedAttempts,
      nowIso(),
      id
    );

    return this.get(id);
  }

  updateStatus(id: string, status: OrchestratorTaskStatus) {
    return this.update(id, { status });
  }

  delete(id: string) {
    this.database.migrate();
    const result = this.database.open().prepare("DELETE FROM tasks WHERE id = ?").run(id);
    return { ok: true, deleted: Number(result.changes || 0) };
  }

  clearInactive() {
    this.database.migrate();
    const db = this.database.open();
    const rows = db.prepare(`
      SELECT id FROM tasks
      WHERE status NOT IN ('running', 'waiting_permission', 'reviewing')
      ORDER BY created_at ASC
    `).all() as Array<{ id: string }>;

    if (rows.length === 0) return { ok: true, deleted: 0 };

    const remove = db.prepare("DELETE FROM tasks WHERE id = ?");
    db.exec("BEGIN");
    try {
      for (const row of rows) remove.run(row.id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return { ok: true, deleted: rows.length };
  }

  private getDependencies(taskId: string) {
    const rows = this.database.open()
      .prepare("SELECT depends_on_task_id FROM task_dependencies WHERE task_id = ? ORDER BY depends_on_task_id")
      .all(taskId) as Array<{ depends_on_task_id: string }>;
    return rows.map((row) => row.depends_on_task_id);
  }

  private replaceDependencies(taskId: string, dependencies: string[]) {
    const db = this.database.open();
    db.prepare("DELETE FROM task_dependencies WHERE task_id = ?").run(taskId);
    const insert = db.prepare("INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)");
    for (const dependency of dependencies) {
      if (dependency && dependency !== taskId) insert.run(taskId, dependency);
    }
  }
}
