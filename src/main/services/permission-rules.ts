import { app } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PermissionRequest, PermissionRisk, PermissionRule } from "../types";
import { maskSensitiveText } from "./security-utils";

function normalize(input: string) {
  return String(input || "").replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim();
}

function parseArgumentsJson(argumentsJson?: string) {
  if (!argumentsJson) return null;
  try {
    const parsed = JSON.parse(argumentsJson);
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function extractCommandFromArgumentsJson(argumentsJson?: string) {
  const parsed = parseArgumentsJson(argumentsJson);
  if (!parsed) return "";

  for (const key of ["command", "cmd", "script", "input", "path", "file_path"]) {
    const value = parsed[key];
    if (typeof value === "string" && value.trim()) return normalize(value).slice(0, 900);
  }

  return "";
}

export function extractPermissionCommand(question: string, explicitCommand?: string) {
  const explicit = normalize(explicitCommand || "");
  if (explicit) return explicit.slice(0, 900);

  const clean = normalize(question);

  const codeBlock = clean.match(/```(?:\w+)?\s*([\s\S]*?)```/);
  if (codeBlock?.[1]) return normalize(codeBlock[1]).slice(0, 900);

  const quoted = clean.match(/["'`](.{4,500})["'`]/);
  if (quoted?.[1]) return normalize(quoted[1]).slice(0, 900);

  const markers = ["comando:", "command:", "executar:", "run:", "bash:", "shell:"];
  const lower = clean.toLowerCase();
  for (const marker of markers) {
    const index = lower.indexOf(marker);
    if (index >= 0) return clean.slice(index + marker.length).trim().slice(0, 900);
  }

  return clean.slice(0, 900);
}

export function classifyPermissionRisk(question: string, explicitCommand?: string): PermissionRisk {
  const detectedCommand = maskSensitiveText(extractPermissionCommand(question, explicitCommand));
  const command = detectedCommand.toLowerCase();
  const destructive = [
    /\brm\s+-rf\b/,
    /\brmdir\b.*\/(s|q)/,
    /\bdel\b.*\/(s|q|f)/,
    /\bformat\b/,
    /\bdiskpart\b/,
    /\breg\s+delete\b/,
    /\bgit\s+reset\s+--hard\b/,
    /\bgit\s+clean\s+-f/,
    /\bremove-item\b.*-(recurse|force)/,
    /\bremove-item\b.*\brm\b/,
    /\bmove-item\b.*\.\./,
    /\bcopy-item\b.*\.\./,
    /\bnew-item\b.*\.\./,
    /\bshutdown\b/,
    /\brestart-computer\b/
  ];

  if (destructive.some((pattern) => pattern.test(command))) {
    return {
      level: "alto",
      title: "Risco alto",
      reason: "A acao parece destrutiva ou pode apagar/reverter arquivos. Revise manualmente antes de permitir.",
      command: detectedCommand,
      canRemember: false
    };
  }

  const medium = [
    /\bnpm\s+(install|i)\b/,
    /\bpnpm\s+(install|add)\b/,
    /\byarn\s+(install|add)\b/,
    /\bpip\s+install\b/,
    /\bbun\s+(install|add)\b/,
    /\bcurl\b/,
    /\bwget\b/,
    /\binvoke-webrequest\b/,
    /\bset-executionpolicy\b/,
    /\bgit\s+(push|pull|checkout|merge|rebase)\b/,
    /\bchmod\b/,
    /\bchown\b/
  ];

  if (medium.some((pattern) => pattern.test(command))) {
    return {
      level: "medio",
      title: "Risco medio",
      reason: "A acao pode alterar dependencias, rede, Git ou permissoes. Permita apenas se fizer sentido para o projeto.",
      command: detectedCommand,
      canRemember: true
    };
  }

  return {
    level: "baixo",
    title: "Risco baixo",
    reason: "A acao parece rotineira, mas ainda pode afetar o projeto local.",
    command: detectedCommand,
    canRemember: true
  };
}

function signatureFor(question: string, command?: string) {
  return crypto.createHash("sha256").update(normalize(extractPermissionCommand(question, command)).toLowerCase()).digest("hex").slice(0, 24);
}

function projectKey(workspacePath?: string) {
  return normalize(workspacePath || "global").toLowerCase();
}

export class PermissionRulesService {
  private readonly filePath: string;

  constructor() {
    this.filePath = path.join(app.getPath("userData"), "permission-rules.json");
  }

  enrich(request: PermissionRequest, workspacePath?: string): PermissionRequest {
    const command = request.command || extractCommandFromArgumentsJson(request.argumentsJson);
    const risk = classifyPermissionRisk(request.question, command);
    return {
      ...request,
      risk,
      command: risk.command,
      canRemember: risk.canRemember,
      workspacePath,
      signature: signatureFor(request.question, risk.command)
    };
  }

  findAutoDecision(request: PermissionRequest, workspacePath?: string): "y" | "n" | null {
    const enriched = this.enrich(request, workspacePath);
    if (enriched.risk?.level === "alto") return null;
    const key = projectKey(workspacePath);
    const found = this.read().find((rule) => rule.projectKey === key && rule.signature === enriched.signature && rule.enabled !== false);
    if (!found) return null;
    return found.decision === "allow" ? "y" : "n";
  }

  remember(request: PermissionRequest, workspacePath: string | undefined, decision: "allow" | "deny") {
    const enriched = this.enrich(request, workspacePath);
    const key = projectKey(workspacePath);
    const rules = this.read().filter((rule) => !(rule.projectKey === key && rule.signature === enriched.signature));
    const now = new Date().toISOString();
    const rule: PermissionRule = {
      id: `rule-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      projectKey: key,
      workspacePath,
      signature: enriched.signature || signatureFor(request.question, enriched.command),
      command: enriched.command || extractPermissionCommand(request.question),
      question: maskSensitiveText(request.question),
      decision,
      riskLevel: enriched.risk?.level || "medio",
      createdAt: now,
      updatedAt: now,
      enabled: true
    };
    rules.unshift(rule);
    this.write(rules);
    return rule;
  }

  list(workspacePath?: string) {
    const key = projectKey(workspacePath);
    return this.read().filter((rule) => rule.projectKey === key);
  }

  clear(workspacePath?: string) {
    const key = projectKey(workspacePath);
    const before = this.read();
    const after = before.filter((rule) => rule.projectKey !== key);
    this.write(after);
    return { ok: true, deleted: before.length - after.length };
  }

  private read(): PermissionRule[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private write(rules: PermissionRule[]) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(rules, null, 2), "utf8");
  }
}
