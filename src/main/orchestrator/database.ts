import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type OrchestratorDatabaseHealth = {
  ok: boolean;
  path: string;
  version: number;
  message: string;
};

const CURRENT_SCHEMA_VERSION = 5;

const MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        default_provider TEXT,
        default_model TEXT,
        can_edit_files INTEGER NOT NULL DEFAULT 0,
        can_run_commands INTEGER NOT NULL DEFAULT 0,
        can_use_premium_model INTEGER NOT NULL DEFAULT 0,
        system_prompt TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS agent_models (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        task_type TEXT NOT NULL,
        score REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(agent_id) REFERENCES agents(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        stack_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS project_benchmarks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        score REAL NOT NULL DEFAULT 0,
        strengths_json TEXT NOT NULL DEFAULT '[]',
        weaknesses_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        parent_task_id TEXT,
        project_id TEXT,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        role TEXT NOT NULL,
        provider TEXT,
        model TEXT,
        status TEXT NOT NULL,
        priority TEXT NOT NULL,
        allowed_files_json TEXT NOT NULL DEFAULT '[]',
        blocked_files_json TEXT NOT NULL DEFAULT '[]',
        prompt TEXT NOT NULL DEFAULT '',
        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',
        requires_premium_review INTEGER NOT NULL DEFAULT 0,
        premium_escalated_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(parent_task_id) REFERENCES tasks(id) ON DELETE SET NULL,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
      )`,
      `CREATE TABLE IF NOT EXISTS task_dependencies (
        task_id TEXT NOT NULL,
        depends_on_task_id TEXT NOT NULL,
        PRIMARY KEY(task_id, depends_on_task_id),
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY(depends_on_task_id) REFERENCES tasks(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        agent_id TEXT,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        cost_estimate REAL,
        error_message TEXT,
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY(agent_id) REFERENCES agents(id) ON DELETE SET NULL
      )`,
      `CREATE TABLE IF NOT EXISTS run_messages (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS tool_events (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        task_id TEXT,
        kind TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        details TEXT,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE,
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        task_id TEXT,
        run_id TEXT,
        prompt_id TEXT NOT NULL,
        question TEXT NOT NULL,
        command TEXT,
        risk_level TEXT NOT NULL,
        decision TEXT,
        created_at TEXT NOT NULL,
        decided_at TEXT,
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE SET NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE SET NULL
      )`,
      `CREATE TABLE IF NOT EXISTS file_locks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        path TEXT NOT NULL,
        locked_by_run_id TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        released_at TEXT,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY(locked_by_run_id) REFERENCES runs(id) ON DELETE SET NULL
      )`,
      `CREATE TABLE IF NOT EXISTS model_usage (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        cost_estimate REAL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE SET NULL
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        event TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      )`
    ]
  },
  {
    version: 2,
    statements: [
      "ALTER TABLE tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT 'planning'",
      "ALTER TABLE tasks ADD COLUMN project_path TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE tasks ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0"
    ]
  },
  {
    version: 3,
    statements: [
      "ALTER TABLE approvals ADD COLUMN request_id TEXT",
      "ALTER TABLE approvals ADD COLUMN workspace_path TEXT",
      "ALTER TABLE approvals ADD COLUMN can_remember INTEGER NOT NULL DEFAULT 0"
    ]
  },
  {
    version: 4,
    statements: [
      "CREATE INDEX IF NOT EXISTS idx_file_locks_project_active ON file_locks(project_id, released_at, expires_at)",
      "CREATE INDEX IF NOT EXISTS idx_file_locks_task_active ON file_locks(task_id, released_at)"
    ]
  },
  {
    version: 5,
    statements: [
      "CREATE INDEX IF NOT EXISTS idx_model_usage_run ON model_usage(run_id)",
      "CREATE INDEX IF NOT EXISTS idx_model_usage_provider_model ON model_usage(provider, model, created_at)"
    ]
  },
  {
    version: 6,
    statements: [
      // changedFiles: tracks files actually modified during task execution
      "ALTER TABLE tasks ADD COLUMN changed_files_json TEXT NOT NULL DEFAULT '[]'",
      // Performance indexes for the most-queried columns
      "CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)",
      "CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id)",
      "CREATE INDEX IF NOT EXISTS idx_runs_task_status ON runs(task_id, status)",
      "CREATE INDEX IF NOT EXISTS idx_tool_events_run ON tool_events(run_id)"
    ]
  }
];

function nowIso() {
  return new Date().toISOString();
}

export class OrchestratorDatabase {
  private db: DatabaseSync | null = null;

  constructor(private readonly filePath = path.join(app.getPath("userData"), "orchestrator.sqlite")) {}

  path() {
    return this.filePath;
  }

  open() {
    if (this.db) return this.db;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.db = new DatabaseSync(this.filePath);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec("PRAGMA journal_mode = WAL");
    return this.db;
  }

  migrate() {
    const db = this.open();
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      )
    `);

    const rows = db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>;
    const applied = new Set(rows.map((row) => row.version));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      db.exec("BEGIN");
      try {
        for (const statement of migration.statements) db.exec(statement);
        db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(migration.version, nowIso());
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  }

  health(): OrchestratorDatabaseHealth {
    try {
      this.migrate();
      const row = this.open().prepare("SELECT MAX(version) as version FROM schema_migrations").get() as { version?: number } | undefined;
      return {
        ok: true,
        path: this.filePath,
        version: Number(row?.version || 0),
        message: `Banco local pronto. Schema ${Number(row?.version || 0)}/${CURRENT_SCHEMA_VERSION}.`
      };
    } catch (error) {
      return {
        ok: false,
        path: this.filePath,
        version: 0,
        message: error instanceof Error ? error.message : "Falha ao abrir banco local do orquestrador."
      };
    }
  }

  close() {
    if (!this.db) return;
    this.db.close();
    this.db = null;
  }
}
