import { ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import type { AppSettings, LogPayload } from "../types";
import { buildOpenClaudeEnv, writeDesktopEnvFile, writeOpenClaudeLaunchProfile } from "./provider-env";
import { maskSensitiveText } from "./security-utils";

function cleanLog(input: unknown, settings?: AppSettings | null) {
  const withoutAnsi = String(input).replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "");
  return maskSensitiveText(withoutAnsi, [settings?.apiKey, settings?.firecrawlApiKey]);
}

function parsePortFromTarget(target?: string) {
  const raw = String(target || "127.0.0.1:50051");
  const match = raw.match(/:(\d+)$/);
  return match ? Number(match[1]) : 50051;
}

function killWindowsProcessTree(pid: number) {
  return spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
    encoding: "utf8",
    windowsHide: true
  });
}

function killWindowsPort(port: number) {
  const script = [
    `$pids = @(Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)`,
    `foreach ($p in $pids) {`,
    `  try { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } catch {}`,
    `}`
  ].join("; ");

  return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], {
    encoding: "utf8",
    windowsHide: true
  });
}

export class OpenClaudeProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private childPid: number | null = null;
  private lastSettings: AppSettings | null = null;

  constructor(private readonly onLog: (payload: LogPayload) => void) {}

  start(openClaudePath: string, settings: AppSettings) {
    const root = path.resolve(openClaudePath);
    const pkg = path.join(root, "package.json");

    if (!fs.existsSync(pkg)) {
      throw new Error(`package.json não encontrado em: ${root}`);
    }

    if (this.child && !this.child.killed) {
      this.onLog({ type: "info", message: "OpenClaude já está em execução pela interface." });
      return { ok: true, message: "OpenClaude já está em execução." };
    }

    const auditEnvPath = writeDesktopEnvFile(root, settings);
    if (auditEnvPath) {
      this.onLog({ type: "info", message: `Arquivo de referência criado: ${auditEnvPath}` });
    }

    const launchProfilePath = writeOpenClaudeLaunchProfile(root, settings);
    if (launchProfilePath) {
      this.onLog({ type: "info", message: `Perfil de inicialização sincronizado: ${launchProfilePath}` });
    }

    this.onLog({ type: "info", message: `Iniciando OpenClaude em: ${root}` });
    this.onLog({ type: "info", message: `Provider: ${settings.provider} | Modelo: ${settings.model || "padrão do OpenClaude"}` });

    this.lastSettings = settings;
    this.child = spawn("npm", ["run", "dev:grpc"], {
      cwd: root,
      shell: true,
      env: buildOpenClaudeEnv(settings),
      windowsHide: true
    });
    this.childPid = this.child.pid || null;

    this.child.stdout.on("data", (data) => {
      this.onLog({ type: "saida", message: cleanLog(data, settings) });
    });

    this.child.stderr.on("data", (data) => {
      this.onLog({ type: "erro", message: cleanLog(data, settings) });
    });

    this.child.on("exit", (code) => {
      this.onLog({ type: "info", message: `Processo OpenClaude finalizado. Código: ${code ?? "n/a"}` });
      this.child = null;
      this.childPid = null;
    });

    return { ok: true, message: "Comando npm run dev:grpc iniciado." };
  }

  stop(settings?: AppSettings) {
    const config = settings || this.lastSettings;
    const pid = this.childPid || this.child?.pid || null;
    const port = parsePortFromTarget(config?.grpcTarget);
    const messages: string[] = [];

    if (pid) {
      if (process.platform === "win32") {
        const result = killWindowsProcessTree(pid);
        messages.push(cleanLog(result.stdout || result.stderr || `taskkill executado para PID ${pid}.`, config).trim());
      } else {
        try {
          process.kill(-pid, "SIGTERM");
          messages.push(`SIGTERM enviado ao grupo do PID ${pid}.`);
        } catch {
          try {
            process.kill(pid, "SIGTERM");
            messages.push(`SIGTERM enviado ao PID ${pid}.`);
          } catch {
            messages.push(`Não foi possível finalizar PID ${pid}.`);
          }
        }
      }
    }

    if (config?.killPortOnStop !== false && process.platform === "win32") {
      const result = killWindowsPort(port);
      const output = cleanLog(result.stdout || result.stderr || "", config).trim();
      messages.push(output || `Processos na porta ${port} verificados/finalizados.`);
    }

    if (this.child && !this.child.killed) {
      try { this.child.kill(); } catch {}
    }

    this.child = null;
    this.childPid = null;

    return {
      ok: true,
      message: messages.filter(Boolean).join("\n") || "Nenhum processo OpenClaude iniciado pela interface."
    };
  }
}
