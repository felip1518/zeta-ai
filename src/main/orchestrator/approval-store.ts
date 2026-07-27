import { randomUUID } from "node:crypto";
import type { PermissionRequest } from "../types";
import { maskSensitiveText } from "../services/security-utils";
import { OrchestratorDatabase } from "./database";
import type { OrchestratorApproval, OrchestratorDecision, OrchestratorPermissionRisk } from "./types";

type ApprovalRow = {
  id: string;
  task_id: string | null;
  run_id: string | null;
  request_id: string | null;
  workspace_path: string | null;
  prompt_id: string;
  question: string;
  command: string | null;
  risk_level: OrchestratorPermissionRisk;
  decision: OrchestratorDecision | null;
  can_remember: number;
  created_at: string;
  decided_at: string | null;
};

function nowIso() {
  return new Date().toISOString();
}

function toDecision(reply: string): OrchestratorDecision {
  if (reply === "n" || reply === "always:n") return "deny";
  return "allow";
}

function rowToApproval(row: ApprovalRow): OrchestratorApproval {
  return {
    id: row.id,
    taskId: row.task_id || undefined,
    runId: row.run_id || undefined,
    promptId: row.prompt_id,
    question: row.question,
    command: row.command || undefined,
    riskLevel: row.risk_level,
    decision: row.decision || "pending",
    canRemember: row.can_remember === 1,
    createdAt: row.created_at,
    decidedAt: row.decided_at || undefined
  };
}

export class ApprovalStore {
  constructor(private readonly database = new OrchestratorDatabase()) {}

  createPending(request: PermissionRequest, workspacePath?: string): OrchestratorApproval {
    this.database.migrate();
    const id = randomUUID();
    const riskLevel = request.risk?.level || "medio";
    const command = maskSensitiveText(request.command || request.risk?.command || "");
    const canRemember = Boolean(request.canRemember ?? request.risk?.canRemember);
    this.database.open().prepare(`
      INSERT INTO approvals (
        id, request_id, workspace_path, prompt_id, question, command, risk_level, decision,
        can_remember, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.requestId,
      workspacePath || null,
      request.promptId,
      maskSensitiveText(request.question),
      command || null,
      riskLevel,
      "pending",
      canRemember ? 1 : 0,
      nowIso()
    );
    const created = this.get(id);
    if (!created) throw new Error("Falha ao recuperar aprovação criada.");
    return created;
  }

  decideByRequestId(requestId: string, reply: string): OrchestratorApproval | null {
    this.database.migrate();
    this.database.open().prepare(`
      UPDATE approvals
      SET decision = ?, decided_at = ?
      WHERE request_id = ? AND decision = 'pending'
    `).run(toDecision(reply), nowIso(), requestId);
    return this.findByRequestId(requestId);
  }

  expireByRequestId(requestId: string): OrchestratorApproval | null {
    this.database.migrate();
    this.database.open().prepare(`
      UPDATE approvals
      SET decision = 'deny', decided_at = ?
      WHERE request_id = ? AND decision = 'pending'
    `).run(nowIso(), requestId);
    return this.findByRequestId(requestId);
  }

  get(id: string): OrchestratorApproval | null {
    this.database.migrate();
    const row = this.database.open().prepare("SELECT * FROM approvals WHERE id = ?").get(id) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : null;
  }

  findByRequestId(requestId: string): OrchestratorApproval | null {
    this.database.migrate();
    const row = this.database.open()
      .prepare("SELECT * FROM approvals WHERE request_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(requestId) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : null;
  }

  list(limit = 100): OrchestratorApproval[] {
    this.database.migrate();
    const rows = this.database.open()
      .prepare("SELECT * FROM approvals ORDER BY created_at DESC LIMIT ?")
      .all(limit) as ApprovalRow[];
    return rows.map(rowToApproval);
  }
}
