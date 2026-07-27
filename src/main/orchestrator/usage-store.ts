import { randomUUID } from "node:crypto";
import { OrchestratorDatabase } from "./database";
import { isPremiumModel } from "./model-policy";

type UsageRunRow = {
  run_id: string;
  task_id: string;
  task_title: string;
  task_role: string;
  task_type: string;
  project_path: string;
  provider: string;
  model: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  cost_estimate: number | null;
  premium_escalated_reason: string | null;
};

type ModelUsageRow = {
  provider: string;
  model: string;
  runs: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_estimate: number | null;
};

export type ModelUsageSummary = {
  provider: string;
  model: string;
  runs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costEstimate?: number;
  costEstimated: boolean;
  premium: boolean;
};

export type ModelUsageHistoryItem = {
  runId: string;
  taskId: string;
  taskTitle: string;
  role: string;
  taskType: string;
  projectPath: string;
  provider: string;
  model: string;
  status: string;
  startedAt: string;
  finishedAt?: string;
  promptTokens: number;
  completionTokens: number;
  costEstimate?: number;
  premium: boolean;
  premiumReason?: string;
};

export type ModelUsageDashboard = {
  projectPath?: string;
  generatedAt: string;
  totals: {
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costEstimate?: number;
    costEstimated: boolean;
    premiumRuns: number;
  };
  byModel: ModelUsageSummary[];
  premium: ModelUsageHistoryItem[];
  history: ModelUsageHistoryItem[];
  limits: {
    daily?: number;
    monthly?: number;
    configured: boolean;
  };
};

function nowIso() {
  return new Date().toISOString();
}

function numberOrZero(value: number | null | undefined) {
  return Number(value || 0);
}

function rowToHistory(row: UsageRunRow): ModelUsageHistoryItem {
  const promptTokens = numberOrZero(row.prompt_tokens);
  const completionTokens = numberOrZero(row.completion_tokens);
  return {
    runId: row.run_id,
    taskId: row.task_id,
    taskTitle: row.task_title,
    role: row.task_role,
    taskType: row.task_type,
    projectPath: row.project_path,
    provider: row.provider,
    model: row.model,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at || undefined,
    promptTokens,
    completionTokens,
    costEstimate: row.cost_estimate ?? undefined,
    premium: isPremiumModel(row.provider, row.model),
    premiumReason: row.premium_escalated_reason || undefined
  };
}

export class UsageStore {
  constructor(private readonly database = new OrchestratorDatabase()) {}

  recordRunUsage(runId: string) {
    this.database.migrate();
    const row = this.database.open().prepare(`
      SELECT provider, model, prompt_tokens, completion_tokens, cost_estimate
      FROM runs
      WHERE id = ?
    `).get(runId) as {
      provider: string;
      model: string;
      prompt_tokens: number | null;
      completion_tokens: number | null;
      cost_estimate: number | null;
    } | undefined;

    if (!row) return null;

    this.database.open().prepare("DELETE FROM model_usage WHERE run_id = ?").run(runId);
    this.database.open().prepare(`
      INSERT INTO model_usage (
        id, run_id, provider, model, prompt_tokens, completion_tokens, cost_estimate, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      runId,
      row.provider,
      row.model,
      numberOrZero(row.prompt_tokens),
      numberOrZero(row.completion_tokens),
      row.cost_estimate ?? null,
      nowIso()
    );

    return this.database.open().prepare("SELECT * FROM model_usage WHERE run_id = ?").get(runId);
  }

  dashboard(projectPath?: string): ModelUsageDashboard {
    this.database.migrate();
    const where = projectPath ? "WHERE t.project_path = ?" : "";
    const params = projectPath ? [projectPath] : [];
    const rows = this.database.open().prepare(`
      SELECT
        r.id as run_id,
        t.id as task_id,
        t.title as task_title,
        t.role as task_role,
        t.task_type as task_type,
        t.project_path as project_path,
        r.provider as provider,
        r.model as model,
        r.status as status,
        r.started_at as started_at,
        r.finished_at as finished_at,
        r.prompt_tokens as prompt_tokens,
        r.completion_tokens as completion_tokens,
        r.cost_estimate as cost_estimate,
        t.premium_escalated_reason as premium_escalated_reason
      FROM runs r
      INNER JOIN tasks t ON t.id = r.task_id
      ${where}
      ORDER BY r.started_at DESC
      LIMIT 100
    `).all(...params) as UsageRunRow[];

    const history = rows.map(rowToHistory);
    const byModel = this.byModel(projectPath);
    const costValues = history.map((item) => item.costEstimate).filter((value): value is number => typeof value === "number");
    const promptTokens = history.reduce((sum, item) => sum + item.promptTokens, 0);
    const completionTokens = history.reduce((sum, item) => sum + item.completionTokens, 0);

    return {
      projectPath,
      generatedAt: nowIso(),
      totals: {
        runs: history.length,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        costEstimate: costValues.length > 0 ? costValues.reduce((sum, value) => sum + value, 0) : undefined,
        costEstimated: costValues.length === history.length && history.length > 0,
        premiumRuns: history.filter((item) => item.premium).length
      },
      byModel,
      premium: history.filter((item) => item.premium),
      history,
      limits: {
        configured: false
      }
    };
  }

  private byModel(projectPath?: string): ModelUsageSummary[] {
    const where = projectPath ? "WHERE t.project_path = ?" : "";
    const params = projectPath ? [projectPath] : [];
    const rows = this.database.open().prepare(`
      SELECT
        r.provider as provider,
        r.model as model,
        COUNT(*) as runs,
        COALESCE(SUM(r.prompt_tokens), 0) as prompt_tokens,
        COALESCE(SUM(r.completion_tokens), 0) as completion_tokens,
        SUM(r.cost_estimate) as cost_estimate
      FROM runs r
      INNER JOIN tasks t ON t.id = r.task_id
      ${where}
      GROUP BY r.provider, r.model
      ORDER BY runs DESC, provider ASC, model ASC
    `).all(...params) as ModelUsageRow[];

    return rows.map((row) => {
      const promptTokens = numberOrZero(row.prompt_tokens);
      const completionTokens = numberOrZero(row.completion_tokens);
      return {
        provider: row.provider,
        model: row.model,
        runs: Number(row.runs || 0),
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        costEstimate: row.cost_estimate ?? undefined,
        costEstimated: typeof row.cost_estimate === "number",
        premium: isPremiumModel(row.provider, row.model)
      };
    });
  }
}
