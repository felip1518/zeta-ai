import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppSettings } from "../types";
import { OrchestratorDatabase } from "../orchestrator/database";
import { FileLockStore } from "../orchestrator/file-lock-store";

export type DiagnosticStatus = "ok" | "warning" | "error" | "info";

export type DiagnosticCheck = {
  id: string;
  title: string;
  status: DiagnosticStatus;
  value?: string;
  details?: string;
};

export type DiagnosticPortProcess = {
  protocol?: string;
  address?: string;
  port: number;
  state?: string;
  pid?: string;
  raw: string;
};

export type EnvironmentDiagnosticReport = {
  ok: boolean;
  generatedAt: string;
  platform: string;
  hostname: string;
  target: string;
  port: number;
  summary: DiagnosticCheck[];
  tools: DiagnosticCheck[];
  openClaude: DiagnosticCheck[];
  grpc: DiagnosticCheck[];
  provider: DiagnosticCheck[];
  orchestrator: DiagnosticCheck[];
  env: Record<string, string>;
  portProcesses: DiagnosticPortProcess[];
  recommendations: string[];
};

type OrchestratorDiagnostics = {
  checks: DiagnosticCheck[];
  recommendations: string[];
};

const STALE_LOCK_MS = 30 * 60 * 1000;
const STALE_RUN_MS = 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function cutoffIso(ms: number) {
  return new Date(Date.now() - ms).toISOString();
}

function runShell(command: string, timeoutMs = 10000) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const isWindows = process.platform === "win32";
    const file = isWindows ? "cmd.exe" : "/bin/sh";
    const args = isWindows ? ["/d", "/s", "/c", command] : ["-lc", command];

    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 6 * 1024 * 1024 }, (error, stdout, stderr) => {
      const out = String(stdout || "");
      const err = String(stderr || "");
      if (error) {
        reject(new Error((err || out || error.message || "Falha ao executar comando.").trim()));
        return;
      }
      resolve({ stdout: out, stderr: err });
    });
  });
}

function mask(value?: string) {
  if (!value) return "";
  const trimmed = String(value);
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

function safeReadJson(filePath: string) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function statusFromBoolean(ok: boolean, value?: string): DiagnosticStatus {
  if (ok) return "ok";
  if (value) return "warning";
  return "error";
}

function parsePort(target: string) {
  const raw = String(target || "127.0.0.1:50051");
  const match = raw.match(/:(\d+)$/);
  return match ? Number(match[1]) : 50051;
}

function countValue(row: unknown) {
  return Number((row as { count?: number })?.count || 0);
}

async function commandVersion(command: string, args = "--version") {
  const whereCmd = process.platform === "win32" ? `where ${command}` : `command -v ${command}`;
  let found = "";
  try {
    found = (await runShell(whereCmd, 6000)).stdout.trim().split(/\r?\n/).filter(Boolean).join(" | ");
  } catch {
    found = "";
  }

  if (!found) {
    return {
      found: false,
      path: "",
      version: ""
    };
  }

  let version = "";
  try {
    version = (await runShell(`${command} ${args}`, 8000)).stdout.trim().split(/\r?\n/)[0] || "";
  } catch (error) {
    version = error instanceof Error ? error.message : "";
  }

  return { found: true, path: found, version };
}

async function findOpenClaudeGlobal() {
  const cmd = process.platform === "win32" ? "where openclaude" : "command -v openclaude";
  try {
    const found = (await runShell(cmd, 6000)).stdout.trim().split(/\r?\n/).filter(Boolean);
    let version = "";
    try {
      version = (await runShell("openclaude --version", 8000)).stdout.trim().split(/\r?\n/)[0] || "";
    } catch {
      version = "";
    }
    return { found, version };
  } catch {
    return { found: [] as string[], version: "" };
  }
}

async function listPortProcesses(port: number): Promise<DiagnosticPortProcess[]> {
  if (!port) return [];

  try {
    if (process.platform === "win32") {
      const output = (await runShell(`netstat -ano | findstr :${port}`, 8000)).stdout;
      return output.split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split(/\s+/);
          const address = parts[1] || "";
          const state = parts.length >= 5 ? parts[3] : "";
          const pid = parts[parts.length - 1] || "";
          return {
            protocol: parts[0],
            address,
            port,
            state,
            pid,
            raw: line
          };
        });
    }

    const output = (await runShell(`(lsof -nP -iTCP:${port} -sTCP:LISTEN || netstat -anp 2>/dev/null | grep ':${port}')`, 8000)).stdout;
    return output.split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({
        port,
        raw: line
      }));
  } catch {
    return [];
  }
}

async function killPortProcesses(port: number) {
  const processes = await listPortProcesses(port);
  const pids = Array.from(new Set(processes.map((item) => item.pid).filter(Boolean))) as string[];

  if (pids.length === 0) {
    return { ok: false, message: `Nenhum processo encontrado na porta ${port}.`, killed: [] as string[] };
  }

  const killed: string[] = [];
  for (const pid of pids) {
    try {
      if (process.platform === "win32") {
        await runShell(`taskkill /F /PID ${pid}`, 8000);
      } else {
        await runShell(`kill -9 ${pid}`, 8000);
      }
      killed.push(pid);
    } catch {
      // Best-effort: o diagnostico deve continuar mesmo se um PID nao puder ser finalizado.
    }
  }

  return {
    ok: killed.length > 0,
    message: killed.length > 0
      ? `Processo(s) finalizado(s) na porta ${port}: ${killed.join(", ")}.`
      : `Nao foi possivel finalizar processo(s) na porta ${port}.`,
    killed
  };
}

function readProfile(openClaudePath?: string) {
  if (!openClaudePath) return null;
  return safeReadJson(path.join(openClaudePath, ".openclaude-profile.json"));
}

function buildEnvSnapshot(settings: AppSettings, profile: any) {
  const keys = [
    "CLAUDE_CODE_USE_OPENAI",
    "CLAUDE_CODE_USE_GEMINI",
    "CLAUDE_CODE_USE_GITHUB",
    "OPENAI_BASE_URL",
    "OPENAI_MODEL",
    "OPENAI_API_KEY",
    "GEMINI_MODEL",
    "GEMINI_API_KEY",
    "FIRECRAWL_API_KEY",
    "TAVILY_API_KEY",
    "EXA_API_KEY",
    "YOU_API_KEY",
    "JINA_API_KEY",
    "BING_API_KEY"
  ];

  const env: Record<string, string> = {};
  for (const key of keys) {
    const raw = process.env[key] || profile?.env?.[key] || profile?.[key] || "";
    if (/KEY|TOKEN|SECRET/i.test(key)) env[key] = raw ? mask(raw) : "";
    else env[key] = raw ? String(raw) : "";
  }

  env.ZETA_AI_PROVIDER = settings.provider || "";
  env.ZETA_AI_MODEL = settings.model || "";
  env.OPENCLAUDE_PATH = settings.openClaudePath || "";
  env.WORKSPACE_PATH = settings.workspacePath || "";
  env.GRPC_TARGET = settings.grpcTarget || "";

  return env;
}

export class EnvironmentDiagnosticsService {
  private readonly locks: FileLockStore;

  constructor(private readonly database = new OrchestratorDatabase()) {
    this.locks = new FileLockStore(database);
  }

  async run(settings: AppSettings): Promise<EnvironmentDiagnosticReport> {
    const target = settings.grpcTarget || "127.0.0.1:50051";
    const port = parsePort(target);
    const [node, npm, bun, git, globalOpenClaude, portProcesses] = await Promise.all([
      commandVersion("node"),
      commandVersion("npm", "--version"),
      commandVersion("bun", "--version"),
      commandVersion("git", "--version"),
      findOpenClaudeGlobal(),
      listPortProcesses(port)
    ]);
    const databaseHealth = this.database.health();
    const orchestratorDiagnostics = this.inspectOrchestrator(databaseHealth);

    const openClaudePath = settings.openClaudePath ? path.resolve(settings.openClaudePath) : "";
    const packageJsonPath = openClaudePath ? path.join(openClaudePath, "package.json") : "";
    const protoPath = settings.protoPath || (openClaudePath ? path.join(openClaudePath, "src", "proto", "openclaude.proto") : "");
    const envAuditPath = openClaudePath ? path.join(openClaudePath, ".env.zeta-ai-desktop") : "";

    const pkg = safeReadJson(packageJsonPath);
    const profile = readProfile(openClaudePath);
    const scripts = pkg?.scripts || {};
    const hasDevGrpc = Boolean(scripts["dev:grpc"]);
    const hasProto = Boolean(protoPath && fs.existsSync(protoPath));
    const hasPackage = Boolean(pkg);
    const hasProfile = Boolean(profile);
    const hasEnvAudit = Boolean(envAuditPath && fs.existsSync(envAuditPath));
    const globalFound = globalOpenClaude.found.length > 0;
    const sameAsLocal = globalOpenClaude.found.some((entry) => openClaudePath && entry.toLowerCase().includes(openClaudePath.toLowerCase()));
    const unexpectedGlobal = globalFound && !sameAsLocal;

    const providerProfile = profile?.provider || profile?.selectedProvider || profile?.name || "";
    const profileModel =
      profile?.model ||
      profile?.OPENAI_MODEL ||
      profile?.GEMINI_MODEL ||
      profile?.env?.OPENAI_MODEL ||
      profile?.env?.GEMINI_MODEL ||
      "";

    const env = buildEnvSnapshot(settings, profile);

    const tools: DiagnosticCheck[] = [
      {
        id: "node",
        title: "Node.js",
        status: statusFromBoolean(node.found, node.version),
        value: node.version || "nao encontrado",
        details: node.path
      },
      {
        id: "npm",
        title: "npm",
        status: statusFromBoolean(npm.found, npm.version),
        value: npm.version || "nao encontrado",
        details: npm.path
      },
      {
        id: "bun",
        title: "Bun",
        status: statusFromBoolean(bun.found, bun.version),
        value: bun.version || "nao encontrado",
        details: bun.path
      },
      {
        id: "git",
        title: "Git",
        status: statusFromBoolean(git.found, git.version),
        value: git.version || "nao encontrado",
        details: git.path
      }
    ];

    const openClaude: DiagnosticCheck[] = [
      {
        id: "local-path",
        title: "OpenClaude local",
        status: hasPackage ? "ok" : "error",
        value: openClaudePath || "nao selecionado",
        details: hasPackage ? `package.json detectado${pkg?.version ? ` - versao ${pkg.version}` : ""}` : "Selecione a pasta raiz do OpenClaude."
      },
      {
        id: "dev-grpc",
        title: "Script dev:grpc",
        status: hasDevGrpc ? "ok" : "error",
        value: hasDevGrpc ? "disponivel" : "nao encontrado",
        details: hasDevGrpc ? scripts["dev:grpc"] : "O package.json local nao contem o script dev:grpc."
      },
      {
        id: "proto",
        title: "Arquivo openclaude.proto",
        status: hasProto ? "ok" : "error",
        value: hasProto ? protoPath : "nao encontrado",
        details: "Necessario para o cliente gRPC da GUI."
      },
      {
        id: "profile",
        title: "Perfil OpenClaude",
        status: hasProfile ? "ok" : "warning",
        value: hasProfile ? ".openclaude-profile.json detectado" : "nao encontrado",
        details: hasProfile ? `${providerProfile || "provider nao identificado"}${profileModel ? ` - ${profileModel}` : ""}` : "A GUI ainda pode iniciar via env, mas o perfil ajuda a evitar divergencias."
      },
      {
        id: "global",
        title: "OpenClaude global",
        status: unexpectedGlobal ? "warning" : "ok",
        value: globalFound ? globalOpenClaude.found.join(" | ") : "nao encontrado",
        details: unexpectedGlobal
          ? "Existe um openclaude global que pode interferir se for chamado fora da pasta local."
          : (globalOpenClaude.version || "Sem interferencia global detectada.")
      }
    ];

    const grpc: DiagnosticCheck[] = [
      {
        id: "target",
        title: "gRPC target",
        status: "info",
        value: target,
        details: `Porta analisada: ${port}`
      },
      {
        id: "port",
        title: `Porta ${port}`,
        status: portProcesses.length > 0 ? "ok" : "warning",
        value: portProcesses.length > 0 ? `${portProcesses.length} processo(s) detectado(s)` : "sem processo escutando",
        details: portProcesses.map((item) => item.raw).join("\n") || "O OpenClaude pode ainda nao estar iniciado."
      }
    ];

    const needsBaseUrl = settings.provider === "openrouter" || settings.provider === "openai" || settings.provider === "custom-openai";
    const provider: DiagnosticCheck[] = [
      {
        id: "provider",
        title: "Provider configurado",
        status: settings.provider ? "ok" : "warning",
        value: settings.provider || "nao definido",
        details: `Modelo: ${settings.model || "nao definido"}`
      },
      {
        id: "base-url",
        title: "Base URL",
        status: needsBaseUrl ? (settings.baseUrl ? "ok" : "warning") : "info",
        value: settings.baseUrl || "padrao do provider",
        details: "Para OpenRouter, normalmente use https://openrouter.ai/api/v1."
      },
      {
        id: "api-key",
        title: "API key",
        status: settings.apiKey ? "ok" : "warning",
        value: settings.apiKey ? mask(settings.apiKey) : "nao configurada",
        details: "A chave nunca e exibida completa no diagnostico."
      },
      {
        id: "env-audit",
        title: "Arquivo de auditoria",
        status: hasEnvAudit ? "ok" : "info",
        value: hasEnvAudit ? envAuditPath : "nao criado",
        details: hasEnvAudit ? "Arquivo .env.zeta-ai-desktop detectado." : "Sera criado quando a GUI iniciar/sincronizar o OpenClaude."
      }
    ];

    const recommendations: string[] = [];
    if (!node.found) recommendations.push("Instale Node.js ou confirme se o PATH do Windows esta correto.");
    if (!npm.found) recommendations.push("npm nao foi encontrado. Reinstale Node.js com npm habilitado.");
    if (!bun.found) recommendations.push("Bun nao foi encontrado. O OpenClaude local usa bun no script dev:grpc.");
    if (!git.found) recommendations.push("Git nao foi encontrado. O painel de arquivos alterados/diff depende do Git.");
    if (!hasPackage) recommendations.push("Selecione a pasta raiz correta do OpenClaude local.");
    if (!hasDevGrpc) recommendations.push("Confirme se o repositorio local do OpenClaude esta atualizado e possui script dev:grpc.");
    if (!hasProto) recommendations.push("Confirme se existe src/proto/openclaude.proto na pasta do OpenClaude.");
    if (unexpectedGlobal) recommendations.push("Remova ou evite o openclaude global para nao misturar versoes.");
    if (portProcesses.length === 0) recommendations.push("A porta gRPC esta livre/sem listener. Inicie o OpenClaude pela GUI.");
    if (!settings.apiKey && !["ollama", "lmstudio"].includes(settings.provider)) recommendations.push("Configure a API key do provider ativo nas Configuracoes.");
    recommendations.push(...orchestratorDiagnostics.recommendations);

    const orchestrator = orchestratorDiagnostics.checks;
    const allChecks = [...tools, ...openClaude, ...grpc, ...provider, ...orchestrator];
    const hasError = allChecks.some((check) => check.status === "error");
    const hasWarning = allChecks.some((check) => check.status === "warning");

    const summary: DiagnosticCheck[] = [
      {
        id: "overall",
        title: "Estado geral",
        status: hasError ? "error" : hasWarning ? "warning" : "ok",
        value: hasError ? "atencao necessaria" : hasWarning ? "funcional com avisos" : "ambiente pronto",
        details: recommendations[0] || "Nenhuma recomendacao critica detectada."
      },
      {
        id: "platform",
        title: "Sistema",
        status: "info",
        value: `${process.platform} ${process.arch}`,
        details: `${os.type()} ${os.release()} - ${os.hostname()}`
      }
    ];

    return {
      ok: !hasError,
      generatedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      hostname: os.hostname(),
      target,
      port,
      summary,
      tools,
      openClaude,
      grpc,
      provider,
      orchestrator,
      env,
      portProcesses,
      recommendations
    };
  }

  async killPort(settings: AppSettings) {
    const port = parsePort(settings.grpcTarget || "127.0.0.1:50051");
    return killPortProcesses(port);
  }

  clearStaleOrchestratorLocks() {
    const result = this.locks.clearStaleLocks(STALE_LOCK_MS);
    return {
      ok: true,
      message: result.cleared > 0
        ? `${result.cleared} lock(s) travado(s) liberado(s).`
        : "Nenhum lock travado encontrado.",
      cleared: result.cleared,
      paths: result.paths
    };
  }

  private inspectOrchestrator(databaseHealth: ReturnType<OrchestratorDatabase["health"]>): OrchestratorDiagnostics {
    const checks: DiagnosticCheck[] = [
      {
        id: "orchestrator-db",
        title: "Banco local do orquestrador",
        status: databaseHealth.ok ? "ok" : "error",
        value: databaseHealth.ok ? `schema ${databaseHealth.version}` : "falha",
        details: `${databaseHealth.message}\n${databaseHealth.path}`
      }
    ];

    if (!databaseHealth.ok) {
      return {
        checks,
        recommendations: ["Corrija o banco local do orquestrador antes de executar tarefas multiagente."]
      };
    }

    const db = this.database.open();
    const current = nowIso();
    const staleRunCutoff = cutoffIso(STALE_RUN_MS);
    const staleLockCutoff = cutoffIso(STALE_LOCK_MS);

    const taskSummary = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued,
        SUM(CASE WHEN status IN ('running', 'waiting_permission', 'reviewing') THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS blocked
      FROM tasks
    `).get() as { total?: number; queued?: number; active?: number; failed?: number; blocked?: number } | undefined;

    const stuckTasks = countValue(db.prepare(`
      SELECT COUNT(*) AS count
      FROM tasks
      WHERE status IN ('running', 'waiting_permission', 'reviewing')
        AND updated_at <= ?
    `).get(staleRunCutoff));

    const runningRuns = countValue(db.prepare("SELECT COUNT(*) AS count FROM runs WHERE status = 'running'").get());
    const stuckRuns = countValue(db.prepare(`
      SELECT COUNT(*) AS count
      FROM runs
      WHERE status = 'running'
        AND started_at <= ?
    `).get(staleRunCutoff));

    const activeLocks = countValue(db.prepare(`
      SELECT COUNT(*) AS count
      FROM file_locks
      WHERE released_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
    `).get(current));

    const staleLocks = countValue(db.prepare(`
      SELECT COUNT(*) AS count
      FROM file_locks AS lock
      LEFT JOIN tasks AS task ON task.id = lock.task_id
      WHERE lock.released_at IS NULL
        AND (
          (lock.expires_at IS NOT NULL AND lock.expires_at <= ?)
          OR lock.created_at <= ?
          OR task.id IS NULL
          OR task.status NOT IN ('queued', 'running', 'waiting_permission', 'reviewing')
        )
    `).get(current, staleLockCutoff));

    const providersConfigured = countValue(db.prepare(`
      SELECT COUNT(*) AS count
      FROM agent_models
      WHERE provider <> ''
        AND model <> ''
    `).get());

    checks.push(
      {
        id: "orchestrator-tasks",
        title: "Tarefas multiagente",
        status: stuckTasks > 0 ? "warning" : "ok",
        value: `${Number(taskSummary?.total || 0)} tarefa(s)`,
        details: [
          `Fila: ${Number(taskSummary?.queued || 0)}`,
          `Ativas: ${Number(taskSummary?.active || 0)}`,
          `Falhas: ${Number(taskSummary?.failed || 0)}`,
          `Bloqueadas: ${Number(taskSummary?.blocked || 0)}`,
          `Travadas ha mais de 60 min: ${stuckTasks}`
        ].join("\n")
      },
      {
        id: "orchestrator-runs",
        title: "Runs do orquestrador",
        status: stuckRuns > 0 ? "warning" : "ok",
        value: `${runningRuns} run(s) em execucao`,
        details: `Runs em execucao ha mais de 60 min: ${stuckRuns}`
      },
      {
        id: "orchestrator-locks",
        title: "File locks",
        status: staleLocks > 0 ? "warning" : "ok",
        value: `${activeLocks} lock(s) ativo(s)`,
        details: [
          `Locks travados/expirados: ${staleLocks}`,
          "Use a acao de limpeza somente com confirmacao quando nao houver execucao valida usando esses arquivos."
        ].join("\n")
      },
      {
        id: "orchestrator-models",
        title: "Modelos avaliados",
        status: providersConfigured > 0 ? "ok" : "info",
        value: providersConfigured > 0 ? `${providersConfigured} registro(s)` : "sem benchmark salvo",
        details: providersConfigured > 0
          ? "Ha modelos registrados em agent_models para selecao do orquestrador."
          : "O CTO ainda pode selecionar modelos via politica padrao ate existir benchmark salvo."
      }
    );

    const recommendations: string[] = [];
    if (staleLocks > 0) recommendations.push("Revise a aba Orquestrador e use Limpar locks travados se nao houver tarefa real em execucao.");
    if (stuckRuns > 0) recommendations.push("Cancele ou investigue runs em execucao ha mais de 60 minutos antes de iniciar nova missao.");
    if (stuckTasks > 0) recommendations.push("Verifique tarefas paradas em running, waiting_permission ou reviewing e cancele quando necessario.");

    return { checks, recommendations };
  }
}
