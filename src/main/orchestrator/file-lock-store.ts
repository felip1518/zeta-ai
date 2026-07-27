import { randomUUID } from "node:crypto";
import * as path from "node:path";
import { OrchestratorDatabase } from "./database";
import type { OrchestratorFileLock, OrchestratorTask } from "./types";

type ProjectRow = {
  id: string;
  path: string;
  name: string;
  stack_json: string;
  created_at: string;
  updated_at: string;
};

type FileLockRow = {
  id: string;
  project_id: string;
  task_id: string;
  path: string;
  locked_by_run_id: string | null;
  expires_at: string | null;
  created_at: string;
  released_at: string | null;
};

export type AcquireFileLocksResult =
  | { ok: true; projectId: string; locks: OrchestratorFileLock[] }
  | { ok: false; projectId: string; message: string; conflict: OrchestratorFileLock };

const DEFAULT_LOCK_TTL_MS = 30 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function addMs(value: number) {
  return new Date(Date.now() + value).toISOString();
}

function normalizeProjectPath(value: string) {
  return path.resolve(value.trim());
}

function normalizeLockPath(value: string) {
  const cleaned = value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/g, "");
  if (!cleaned || cleaned === ".") return ".";
  if (cleaned.includes("\0")) return "";
  if (cleaned.startsWith("/") || /^[a-z]:/i.test(cleaned)) return "";
  if (cleaned.split("/").some((part) => part === ".." || part === ".git")) return "";
  return cleaned;
}

function rowToLock(row: FileLockRow): OrchestratorFileLock {
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.task_id,
    path: row.path,
    lockedByRunId: row.locked_by_run_id || undefined,
    expiresAt: row.expires_at || undefined,
    createdAt: row.created_at,
    releasedAt: row.released_at || undefined
  };
}

function pathsOverlap(a: string, b: string) {
  if (a === "." || b === ".") return true;
  if (a === b) return true;
  return a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export class FileLockStore {
  constructor(private readonly database = new OrchestratorDatabase()) {}

  acquireForTask(task: OrchestratorTask, ttlMs = DEFAULT_LOCK_TTL_MS): AcquireFileLocksResult {
    this.database.migrate();
    const db = this.database.open();
    const projectId = this.ensureProject(task.projectPath);
    const lockPaths = this.lockPathsForTask(task);

    this.recoverExpired(projectId);

    const activeLocks = this.listActive(projectId);
    for (const lockPath of lockPaths) {
      const conflict = activeLocks.find((lock) => lock.taskId !== task.id && pathsOverlap(lock.path, lockPath));
      if (conflict) {
        return {
          ok: false,
          projectId,
          conflict,
          message: `Arquivo bloqueado por outra tarefa: ${conflict.path}`
        };
      }
    }

    db.exec("BEGIN");
    try {
      const createdAt = nowIso();
      const expiresAt = addMs(ttlMs);
      const insert = db.prepare(`
        INSERT INTO file_locks (id, project_id, task_id, path, locked_by_run_id, expires_at, created_at, released_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
      `);

      for (const lockPath of lockPaths) {
        insert.run(randomUUID(), projectId, task.id, lockPath, null, expiresAt, createdAt);
      }

      this.audit("file_locks_acquired", {
        project_id: projectId,
        task_id: task.id,
        paths: lockPaths
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return { ok: true, projectId, locks: this.listByTask(task.id).filter((lock) => !lock.releasedAt) };
  }

  releaseTask(taskId: string) {
    this.database.migrate();
    const releasedAt = nowIso();
    const active = this.listByTask(taskId).filter((lock) => !lock.releasedAt);
    const result = this.database.open()
      .prepare("UPDATE file_locks SET released_at = ? WHERE task_id = ? AND released_at IS NULL")
      .run(releasedAt, taskId);
    if (Number(result.changes || 0) > 0) {
      this.audit("file_locks_released", {
        task_id: taskId,
        count: Number(result.changes || 0),
        paths: active.map((lock) => lock.path)
      });
    }
    return { released: Number(result.changes || 0) };
  }

  clearStaleLocks(staleMs = DEFAULT_LOCK_TTL_MS) {
    this.database.migrate();
    const db = this.database.open();
    const releasedAt = nowIso();
    const staleBefore = new Date(Date.now() - staleMs).toISOString();
    const stale = db.prepare(`
      SELECT lock.*
      FROM file_locks AS lock
      LEFT JOIN tasks AS task ON task.id = lock.task_id
      WHERE lock.released_at IS NULL
        AND (
          (lock.expires_at IS NOT NULL AND lock.expires_at <= ?)
          OR lock.created_at <= ?
          OR task.id IS NULL
          OR task.status NOT IN ('queued', 'running', 'waiting_permission', 'reviewing')
        )
      ORDER BY lock.created_at ASC
    `).all(releasedAt, staleBefore) as FileLockRow[];

    if (stale.length === 0) return { cleared: 0, paths: [] as string[] };

    const ids = stale.map((lock) => lock.id);
    const update = db.prepare("UPDATE file_locks SET released_at = ? WHERE id = ? AND released_at IS NULL");
    db.exec("BEGIN");
    try {
      for (const id of ids) update.run(releasedAt, id);
      this.audit("file_locks_stale_cleared", {
        count: stale.length,
        paths: stale.map((lock) => lock.path)
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return {
      cleared: stale.length,
      paths: Array.from(new Set(stale.map((lock) => lock.path)))
    };
  }

  listActive(projectId: string): OrchestratorFileLock[] {
    this.database.migrate();
    const rows = this.database.open().prepare(`
      SELECT * FROM file_locks
      WHERE project_id = ?
        AND released_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at ASC
    `).all(projectId, nowIso()) as FileLockRow[];
    return rows.map(rowToLock);
  }

  listByTask(taskId: string): OrchestratorFileLock[] {
    this.database.migrate();
    const rows = this.database.open()
      .prepare("SELECT * FROM file_locks WHERE task_id = ? ORDER BY created_at ASC")
      .all(taskId) as FileLockRow[];
    return rows.map(rowToLock);
  }

  private recoverExpired(projectId: string) {
    const expired = this.database.open().prepare(`
      SELECT * FROM file_locks
      WHERE project_id = ?
        AND released_at IS NULL
        AND expires_at IS NOT NULL
        AND expires_at <= ?
      ORDER BY created_at ASC
    `).all(projectId, nowIso()) as FileLockRow[];

    if (expired.length === 0) return;

    const releasedAt = nowIso();
    this.database.open().prepare(`
      UPDATE file_locks
      SET released_at = ?
      WHERE project_id = ?
        AND released_at IS NULL
        AND expires_at IS NOT NULL
        AND expires_at <= ?
    `).run(releasedAt, projectId, releasedAt);

    this.audit("file_locks_expired_recovered", {
      project_id: projectId,
      count: expired.length,
      paths: expired.map((lock) => lock.path)
    });
  }

  private lockPathsForTask(task: OrchestratorTask) {
    const rawPaths = task.allowedFiles.length > 0 ? task.allowedFiles : ["."];
    const normalized = rawPaths.map(normalizeLockPath).filter(Boolean);
    return Array.from(new Set(normalized.length > 0 ? normalized : ["."]));
  }

  private ensureProject(projectPath: string) {
    const db = this.database.open();
    const normalizedPath = normalizeProjectPath(projectPath);
    const current = db.prepare("SELECT * FROM projects WHERE path = ?").get(normalizedPath) as ProjectRow | undefined;
    const at = nowIso();
    if (current) return current.id;

    const id = randomUUID();
    db.prepare("INSERT INTO projects (id, path, name, stack_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      id,
      normalizedPath,
      path.basename(normalizedPath) || normalizedPath,
      "[]",
      at,
      at
    );
    return id;
  }

  private audit(event: string, details: Record<string, string | number | string[]>) {
    this.database.open().prepare(`
      INSERT INTO audit_logs (id, scope, event, details_json, created_at)
      VALUES (?, 'task', ?, ?, ?)
    `).run(randomUUID(), event, JSON.stringify(details), nowIso());
  }
}
