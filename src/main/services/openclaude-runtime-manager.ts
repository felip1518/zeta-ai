import { ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { findFreePortWithRetry } from "./free-port";
import { buildRuntimeEnv, writeRuntimeLaunchProfile } from "./provider-env";
import { maskSensitiveText } from "./security-utils";
import type {
  AppSettings,
  OpenClaudeRuntime,
  OpenClaudeRuntimeStatus,
  ProviderId,
  RuntimeConfigInput,
  RuntimeLogPayload
} from "../types";

// ── Helpers ──────────────────────────────────────────────────────────

function cleanLog(input: unknown, secrets: (string | undefined)[]) {
  const withoutAnsi = String(input).replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "");
  return maskSensitiveText(withoutAnsi, secrets);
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

// ── Runtime Key ──────────────────────────────────────────────────────

/**
 * Gera uma chave de runtime baseada em provider + baseUrl + hash da API key.
 * Modelo NÃO faz parte da chave — um mesmo runtime pode rodar vários modelos.
 */
function buildRuntimeKey(config: RuntimeConfigInput): string {
  const provider = config.provider.trim().toLowerCase();
  const baseUrl = (config.baseUrl || "").trim().replace(/\/+$/, "") || "default";
  const apiKey = (config.apiKey || "").trim();
  // Hash simples da API key para evitar colisão — não é criptográfico
  const apiKeyHash = apiKey ? String(hashFnv32(apiKey)) : "no-key";
  return `${provider}::${baseUrl}::${apiKeyHash}`;
}

/** FNV-1a 32-bit — hash rápido, não criptográfico, para dedup de chave. */
function hashFnv32(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ── Runtime Manager ──────────────────────────────────────────────────

type ManagedRuntime = {
  runtime: OpenClaudeRuntime;
  child: ChildProcessWithoutNullStreams | null;
};

export class OpenClaudeRuntimeManager {
  private readonly runtimes = new Map<string, ManagedRuntime>();
  private readonly pendingStarts = new Map<string, Promise<OpenClaudeRuntime>>();
  private onLog: ((payload: RuntimeLogPayload) => void) | null = null;

  /** Registra callback de log para todos os runtimes. */
  setLogHandler(handler: (payload: RuntimeLogPayload) => void) {
    this.onLog = handler;
  }

  private log(payload: RuntimeLogPayload) {
    this.onLog?.(payload);
  }

  // ── Public API ───────────────────────────────────────────────────

  /**
   * Garante que existe um runtime pronto para a configuração fornecida.
   * Reusa runtime existente se provider/baseUrl/apiKey coincidirem.
   * Single-flight: se duas chamadas coincidirem, a segunda aguarda a mesma Promise.
   */
  async ensureRuntime(
    openClaudePath: string,
    config: RuntimeConfigInput
  ): Promise<OpenClaudeRuntime> {
    const root = path.resolve(openClaudePath);
    const pkg = path.join(root, "package.json");

    if (!fs.existsSync(pkg)) {
      throw new Error(`package.json não encontrado em: ${root}`);
    }

    const key = buildRuntimeKey(config);

    // Runtime já pronto?
    const existing = this.runtimes.get(key);
    if (existing && existing.runtime.status === "ready") {
      existing.runtime.lastUsedAt = Date.now();
      this.log({
        type: "info",
        message: `Runtime reutilizado: ${config.provider} → ${existing.runtime.target}`,
        runtimeId: existing.runtime.id,
        provider: config.provider,
        target: existing.runtime.target
      });
      return existing.runtime;
    }

    // Runtime em erro — tenta recriar
    if (existing && existing.runtime.status === "error") {
      await this.stopRuntime(key);
    }

    // Single-flight: já tem start em andamento?
    const pending = this.pendingStarts.get(key);
    if (pending) {
      this.log({
        type: "info",
        message: `Aguardando início de runtime em andamento: ${config.provider}`,
        provider: config.provider
      });
      return pending;
    }

    // Inicia novo runtime
    const promise = this.startRuntime(root, key, config);
    this.pendingStarts.set(key, promise);

    try {
      const runtime = await promise;
      return runtime;
    } finally {
      this.pendingStarts.delete(key);
    }
  }

  /**
   * Retorna o runtime já existente para a configuração, ou undefined.
   * Não inicia um novo runtime.
   */
  getRuntime(config: RuntimeConfigInput): OpenClaudeRuntime | undefined {
    const key = buildRuntimeKey(config);
    const managed = this.runtimes.get(key);
    if (managed && managed.runtime.status === "ready") {
      managed.runtime.lastUsedAt = Date.now();
      return managed.runtime;
    }
    return undefined;
  }

  /** Lista todos os runtimes gerenciados (para diagnóstico/UI). */
  listRuntimes(): OpenClaudeRuntime[] {
    return Array.from(this.runtimes.values()).map((m) => m.runtime);
  }

  /** Para um runtime específico. */
  async stopRuntime(key: string): Promise<void> {
    const managed = this.runtimes.get(key);
    if (!managed) return;

    const runtime = managed.runtime;
    runtime.status = "stopping";
    this.log({
      type: "info",
      message: `Parando runtime: ${runtime.provider} em ${runtime.target}`,
      runtimeId: runtime.id,
      provider: runtime.provider,
      target: runtime.target
    });

    // Mata o processo
    if (managed.child && !managed.child.killed) {
      const pid = runtime.processId || managed.child.pid;
      if (pid && process.platform === "win32") {
        killWindowsProcessTree(pid);
      } else {
        try { managed.child.kill("SIGTERM"); } catch { /* ok */ }
      }
    }

    // Libera a porta no Windows
    if (process.platform === "win32") {
      killWindowsPort(runtime.port);
    }

    runtime.status = "stopped";
    this.runtimes.delete(key);
  }

  /** Para todos os runtimes gerenciados. */
  async shutdownAll(): Promise<void> {
    const keys = Array.from(this.runtimes.keys());
    await Promise.all(keys.map((key) => this.stopRuntime(key)));
  }

  // ── Internal: Start ──────────────────────────────────────────────

  private async startRuntime(
    root: string,
    key: string,
    config: RuntimeConfigInput
  ): Promise<OpenClaudeRuntime> {
    const port = await findFreePortWithRetry(3);
    const target = `127.0.0.1:${port}`;
    const id = randomUUID();

    const runtime: OpenClaudeRuntime = {
      id,
      key,
      provider: config.provider,
      baseUrl: config.baseUrl,
      apiKeyHash: config.apiKey ? String(hashFnv32(config.apiKey)) : undefined,
      port,
      target,
      status: "starting",
      startedAt: Date.now(),
      lastUsedAt: Date.now()
    };

    this.log({
      type: "info",
      message: `Iniciando runtime: ${config.provider} → ${target} (porta ${port})`,
      runtimeId: id,
      provider: config.provider,
      target
    });

    const env = buildRuntimeEnv(config, port);

    this.log({
      type: "debug",
      message: `Env do runtime ${config.provider}: OPENAI_BASE_URL=${env.OPENAI_BASE_URL || "n/a"} GRPC_PORT=${port}`,
      runtimeId: id,
      provider: config.provider,
      target
    });

    // Escreve perfil correto (ou remove antigo) antes de iniciar o processo.
    // Isso evita que o start-grpc.ts leia um .openclaude-profile.json antigo
    // de outro provider e sobrescreva as variaveis de ambiente.
    writeRuntimeLaunchProfile(root, config);

    const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

    const child = spawn(npmBin, ["run", "dev:grpc"], {
      cwd: root,
      shell: process.platform === "win32",
      env: { ...process.env, ...env },
      windowsHide: true
    });

    const managed: ManagedRuntime = { runtime, child };
    this.runtimes.set(key, managed);

    if (child.pid) {
      runtime.processId = child.pid;
    }

    // Captura stdout/stderr
    const secrets = [config.apiKey].filter(Boolean) as string[];

    child.stdout?.on("data", (data) => {
      this.log({
        type: "saida",
        message: cleanLog(data, secrets),
        runtimeId: id,
        provider: config.provider,
        target
      });
    });

    child.stderr?.on("data", (data) => {
      this.log({
        type: "erro",
        message: cleanLog(data, secrets),
        runtimeId: id,
        provider: config.provider,
        target
      });
    });

    // Aguarda o processo ficar pronto ou falhar
    return new Promise<OpenClaudeRuntime>((resolve, reject) => {
      const timeout = setTimeout(() => {
        // Após 30s sem erro, considera pronto
        if (runtime.status === "starting") {
          runtime.status = "ready";
          this.log({
            type: "info",
            message: `Runtime pronto (timeout): ${config.provider} → ${target}`,
            runtimeId: id,
            provider: config.provider,
            target
          });
          resolve(runtime);
        }
      }, 30000);

      // Detecta pronto pela mensagem de bind do gRPC
      const onData = (data: Buffer) => {
        const text = data.toString();
        if (text.includes("gRPC Server running at") || text.includes("Server started on")) {
          clearTimeout(timeout);
          runtime.status = "ready";
          this.log({
            type: "info",
            message: `Runtime pronto: ${config.provider} → ${target}`,
            runtimeId: id,
            provider: config.provider,
            target
          });
          resolve(runtime);
        }
      };

      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);

      child.on("error", (err) => {
        clearTimeout(timeout);
        runtime.status = "error";
        runtime.lastError = err.message;
        this.log({
          type: "erro",
          message: `Runtime falhou ao iniciar: ${config.provider} — ${err.message}`,
          runtimeId: id,
          provider: config.provider,
          target
        });
        reject(new Error(`Falha ao iniciar runtime ${config.provider}: ${err.message}`));
      });

      child.on("exit", (code) => {
        clearTimeout(timeout);
        if (runtime.status === "starting") {
          runtime.status = "error";
          runtime.lastError = `Processo encerrou com código ${code}`;
          this.log({
            type: "erro",
            message: `Runtime encerrou inesperadamente: ${config.provider} — código ${code}`,
            runtimeId: id,
            provider: config.provider,
            target
          });
          reject(new Error(`Runtime ${config.provider} encerrou com código ${code}`));
        } else {
          runtime.status = "stopped";
          this.runtimes.delete(key);
          this.log({
            type: "info",
            message: `Runtime encerrado: ${config.provider} — código ${code}`,
            runtimeId: id,
            provider: config.provider,
            target
          });
        }
      });
    });
  }
}
