import { BrowserWindow, dialog, ipcMain } from "electron";
import path from "node:path";
import fs from "node:fs";
import { OpenClaudeGrpcClient } from "./services/grpc-client";
import { SettingsStore } from "./services/settings-store";
import { SessionStore } from "./services/session-store";
import { FileChangesService } from "./services/file-changes";
import { PermissionRulesService } from "./services/permission-rules";
import { EnvironmentDiagnosticsService } from "./services/environment-diagnostics";
import { registerOrchestratorIpc } from "./services/orchestrator-ipc";
import { maskSensitiveText, resolveExistingDirectory } from "./services/security-utils";
import { formatValidationForChat, listProviderModels, validateProviderSettings, type ProviderValidationResult } from "./services/provider-validator";
import { ApprovalStore } from "./orchestrator/approval-store";
import type { AppSettings, ChatSession, LogPayload, PermissionRequest, PermissionResponse, StoredChatMessage, ToolEvent } from "./types";
import { restoreRendererFocus } from "./window-focus";

function validationCacheKey(settings: AppSettings) {
  return [settings.provider, settings.model, settings.baseUrl || "", Boolean(settings.apiKey)].join("|");
}

function secretValues(settings: AppSettings) {
  return [
    settings.apiKey,
    settings.firecrawlApiKey,
    ...Object.values(settings.providerApiKeys || {})
  ].filter(Boolean) as string[];
}

function withProviderApiKey(settings: AppSettings): AppSettings {
  const apiKey = settings.providerApiKeys?.[settings.provider] ?? settings.apiKey ?? "";
  return { ...settings, apiKey };
}

export function registerIpc(mainWindow: BrowserWindow) {
  const settings = new SettingsStore();
  const grpcClient = new OpenClaudeGrpcClient();
  const sessions = new SessionStore();
  const fileChanges = new FileChangesService();
  const permissionRules = new PermissionRulesService();
  const diagnostics = new EnvironmentDiagnosticsService();
  const approvals = new ApprovalStore();
  const pendingPermissions = new Map<string, { resolve: (reply: string) => void; request: PermissionRequest; workspacePath?: string }>();
  let cachedValidation: { key: string; at: number; result: ProviderValidationResult } | null = null;

  const sendLog = (payload: LogPayload) => {
    if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
    const config = settings.get();
    mainWindow.webContents.send("openclaude:log", {
      ...payload,
      message: maskSensitiveText(payload.message, secretValues(config))
    });
  };

  async function validateWithCache(config: AppSettings, force = false) {
    const key = validationCacheKey(config);
    const cacheTtlMs = 10 * 60 * 1000;
    if (!force && cachedValidation?.key === key && Date.now() - cachedValidation.at < cacheTtlMs) {
      return cachedValidation.result;
    }
    const result = await validateProviderSettings(config, { testCompletion: true, timeoutMs: 15000 });
    cachedValidation = { key, at: Date.now(), result };
    return result;
  }

  const sendToolEvent = (event: ToolEvent) => {
    if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
    const config = settings.get();
    mainWindow.webContents.send("openclaude:tool-event", {
      ...event,
      summary: event.summary ? maskSensitiveText(event.summary, secretValues(config)) : undefined,
      details: event.details ? maskSensitiveText(event.details, secretValues(config)) : undefined
    });
  };

  const sendTextChunk = (chunk: string) => {
    if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
    mainWindow.webContents.send("openclaude:text-chunk", chunk);
  };

  const askPermissionFor = (workspacePath?: string) => (request: PermissionRequest) => {
    const enriched = permissionRules.enrich(request, workspacePath);
    const autoDecision = permissionRules.findAutoDecision(enriched, workspacePath);

    if (autoDecision) {
      sendLog({ type: "info", message: `Permissao aplicada por regra salva: ${enriched.command || enriched.question}` });
      sendToolEvent({
        id: `perm-auto-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        sessionId: undefined,
        kind: "permission",
        toolName: "Permissao",
        status: "success",
        title: autoDecision === "y" ? "Permissao aprovada por regra" : "Permissao negada por regra",
        summary: enriched.command || enriched.question,
        createdAt: new Date().toISOString(),
        completedAt: new Date().toISOString()
      });
      return Promise.resolve(autoDecision);
    }

    return new Promise<string>((resolve) => {
      const timeout = setTimeout(() => {
        if (!pendingPermissions.has(enriched.requestId)) return;
        pendingPermissions.delete(enriched.requestId);
        approvals.expireByRequestId(enriched.requestId);
        sendLog({ type: "info", message: `Permissao sem resposta. Negado automaticamente: ${enriched.question}` });
        mainWindow.webContents.send("openclaude:permission-expired", { requestId: enriched.requestId });
        resolve("n");
      }, 5 * 60 * 1000);

      approvals.createPending(enriched, workspacePath);
      pendingPermissions.set(enriched.requestId, {
        request: enriched,
        workspacePath,
        resolve: (reply: string) => {
          clearTimeout(timeout);
          pendingPermissions.delete(enriched.requestId);
          resolve(reply);
        }
      });

      mainWindow.webContents.send("openclaude:permission-request", enriched);
    });
  };

  // Captura o RuntimeManager para shutdown
  const runtimeManagerForShutdown = registerOrchestratorIpc({
    settings,
    askPermissionFor,
    sendToolEvent,
    sendLog
  });

  ipcMain.handle("app:info", () => ({
    name: "Zeta AI Desktop",
    version: "1.1.0"
  }));

  ipcMain.handle("diagnostics:run", async () => diagnostics.run(settings.get()));

  ipcMain.handle("diagnostics:kill-port", async () => diagnostics.killPort(settings.get()));

  ipcMain.handle("diagnostics:clear-stale-locks", async () => diagnostics.clearStaleOrchestratorLocks());

  ipcMain.handle("settings:get", () => settings.get());

  ipcMain.handle("sessions:list", () => sessions.list());

  ipcMain.handle("sessions:create", (_event, seed?: Partial<ChatSession>) => {
    const config = settings.get();
    return sessions.create({
      title: seed?.title || "Novo chat",
      projectPath: seed?.projectPath || config.workspacePath,
      openClaudePath: seed?.openClaudePath || config.openClaudePath,
      provider: seed?.provider || config.provider,
      model: seed?.model || config.model,
      summary: seed?.summary || "",
      messages: seed?.messages || []
    });
  });

  ipcMain.handle("sessions:get", (_event, id: string) => sessions.get(id));
  ipcMain.handle("sessions:update", (_event, id: string, patch: Partial<ChatSession>) => sessions.update(id, patch));
  ipcMain.handle("sessions:append-messages", (_event, id: string, messages: StoredChatMessage[]) => sessions.appendMessages(id, messages));
  ipcMain.handle("sessions:refresh-summary", (_event, id: string) => sessions.refreshSummary(id));
  ipcMain.handle("sessions:delete", (_event, id: string) => sessions.delete(id));

  ipcMain.handle("files:list-changes", async (_event, workspacePath?: string) => {
    try {
      return await fileChanges.list(workspacePath || settings.get().workspacePath);
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Falha ao listar arquivos alterados.",
        changes: []
      };
    }
  });

  ipcMain.handle("files:diff", async (_event, payload: { workspacePath?: string; file: string }) => {
    try {
      return await fileChanges.diff(payload?.workspacePath || settings.get().workspacePath, payload.file);
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Falha ao carregar diff.",
        file: payload?.file,
        diff: ""
      };
    }
  });

  ipcMain.handle("files:open", async (_event, payload: { workspacePath?: string; file: string }) => {
    try {
      return await fileChanges.open(payload?.workspacePath || settings.get().workspacePath, payload.file);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Falha ao abrir arquivo." };
    }
  });

  ipcMain.handle("files:undo", async (_event, payload: { workspacePath?: string; file: string }) => {
    try {
      return await fileChanges.undo(payload?.workspacePath || settings.get().workspacePath, payload.file);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Falha ao desfazer alteracao." };
    }
  });

  ipcMain.handle("settings:save", (_event, next) => {
    cachedValidation = null;
    const payload = { ...(next || {}) } as Partial<AppSettings>;
    if (payload.workspacePath) payload.workspacePath = resolveExistingDirectory(payload.workspacePath, "Workspace");
    if (payload.openClaudePath) payload.openClaudePath = resolveExistingDirectory(payload.openClaudePath, "OpenClaude");
    if (payload.protoPath) {
      const protoPath = path.resolve(payload.protoPath);
      if (!fs.existsSync(protoPath) || !fs.statSync(protoPath).isFile()) throw new Error("Proto path invalido ou nao encontrado.");
      payload.protoPath = protoPath;
    }
    const saved = settings.set({ ...payload, validateBeforeSend: false });
    restoreRendererFocus(mainWindow);
    return saved;
  });

  ipcMain.handle("provider:models", async (_event, next?: Partial<AppSettings>) => {
    try {
      const config = withProviderApiKey({ ...settings.get(), ...(next || {}) } as AppSettings);
      const models = await listProviderModels(config);
      return { ok: true, models, message: `${models.length} modelo(s) carregado(s).` };
    } catch (error) {
      return { ok: false, models: [], message: error instanceof Error ? error.message : "Falha ao carregar modelos." };
    }
  });

  ipcMain.handle("provider:validate", async (_event, next?: Partial<AppSettings>) => {
    try {
      const config = withProviderApiKey({ ...settings.get(), ...(next || {}) } as AppSettings);
      const result = await validateProviderSettings(config, { testCompletion: true, timeoutMs: 15000 });
      cachedValidation = { key: validationCacheKey(config), at: Date.now(), result };
      return result;
    } catch (error) {
      return {
        ok: false,
        provider: settings.get().provider,
        model: settings.get().model,
        title: "Falha ao validar provider",
        message: error instanceof Error ? error.message : "Erro desconhecido ao validar provider.",
        kind: "network-error"
      };
    }
  });

  ipcMain.handle("permission:respond", (_event, response: PermissionResponse) => {
    const pending = pendingPermissions.get(response.requestId);
    if (!pending) return { ok: false, message: "Solicitacao de permissao nao encontrada ou ja expirada." };

    let reply = response.reply;
    if (reply === "always:y") {
      if (pending.request.canRemember === false || pending.request.risk?.canRemember === false || pending.request.risk?.level === "alto") {
        approvals.decideByRequestId(response.requestId, "y");
        pending.resolve("y");
        return { ok: true, message: "Permissao aprovada uma vez. Regra permanente bloqueada por seguranca." };
      }
      permissionRules.remember(pending.request, pending.workspacePath, "allow");
      reply = "y";
      sendLog({ type: "info", message: "Regra de permissao salva para este projeto." });
    } else if (reply === "always:n") {
      if (pending.request.canRemember === false || pending.request.risk?.canRemember === false || pending.request.risk?.level === "alto") {
        approvals.decideByRequestId(response.requestId, "n");
        pending.resolve("n");
        return { ok: true, message: "Permissao negada uma vez. Regra permanente bloqueada por seguranca." };
      }
      permissionRules.remember(pending.request, pending.workspacePath, "deny");
      reply = "n";
      sendLog({ type: "info", message: "Regra de negacao salva para este projeto." });
    }

    approvals.decideByRequestId(response.requestId, response.reply);
    pending.resolve(reply);
    return { ok: true, message: "Permissao respondida." };
  });

  ipcMain.handle("permission:rules:list", () => permissionRules.list(settings.get().workspacePath));
  ipcMain.handle("permission:rules:clear", () => permissionRules.clear(settings.get().workspacePath));
  ipcMain.handle("permission:history:list", () => approvals.list());

  ipcMain.handle("workspace:select-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Selecionar pasta do projeto",
      properties: ["openDirectory"]
    });

    restoreRendererFocus(mainWindow);

    if (result.canceled || !result.filePaths[0]) return null;
    const folder = result.filePaths[0];
    settings.set({ workspacePath: folder });
    return folder;
  });

  ipcMain.handle("openclaude:select-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Selecionar pasta raiz do OpenClaude",
      properties: ["openDirectory"]
    });

    restoreRendererFocus(mainWindow);

    if (result.canceled || !result.filePaths[0]) return null;

    const openClaudePath = result.filePaths[0];
    const protoPath = path.join(openClaudePath, "src", "proto", "openclaude.proto");

    const next = settings.set({
      openClaudePath,
      protoPath: fs.existsSync(protoPath) ? protoPath : undefined
    });

    return next;
  });

  ipcMain.handle("openclaude:start", async (_event, openClaudePath?: string) => {
    try {
      const config = settings.get();
      const root = openClaudePath || config.openClaudePath;

      if (!root) {
        return { ok: false, message: "Selecione a pasta raiz do OpenClaude antes de iniciar." };
      }

      // Usa RuntimeManager em vez de OpenClaudeProcess (singleton antigo).
      // Cada provider ganha seu proprio runtime com porta dinamica.
      const apiKey = config.providerApiKeys?.[config.provider] ?? config.apiKey ?? "";
      const runtime = await runtimeManagerForShutdown.ensureRuntime(root, {
        provider: config.provider,
        model: config.model,
        baseUrl: config.baseUrl || "",
        apiKey,
        thinkingLevel: config.thinkingLevel,
      });

      return { ok: true, message: `Runtime pronto em ${runtime.target} (${config.provider}).` };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Erro ao iniciar runtime." };
    } finally {
      restoreRendererFocus(mainWindow);
    }
  });

  ipcMain.handle("openclaude:stop", async () => {
    try {
      // Para todos os runtimes gerenciados (chat + orquestrador)
      await runtimeManagerForShutdown.shutdownAll();
      return { ok: true, message: "Todos os runtimes foram parados." };
    } finally {
      restoreRendererFocus(mainWindow);
    }
  });

  ipcMain.handle("openclaude:test", async (_event, payload?: { protoPath?: string; target?: string }) => {
    try {
      const config = settings.get();
      return await grpcClient.ensureConnection(
        payload?.protoPath || config.protoPath,
        payload?.target || config.grpcTarget
      );
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Falha ao testar conexao gRPC." };
    }
  });

  ipcMain.handle(
    "openclaude:send-message",
    async (_event, payload: { text: string; workspacePath?: string; protoPath?: string; target?: string; model?: string; sendModelOverGrpc?: boolean; sessionId?: string }) => {
      try {
        const config = settings.get();

        // Resolve target dinamicamente via RuntimeManager.
        // Se o chat ainda usa o OpenClaudeProcess antigo (grpcTarget fixo),
        // usa o RuntimeManager para porta dinamica por provider.
        let target = payload.target || config.grpcTarget;
        if (config.openClaudePath) {
          try {
            const effectiveProvider = config.provider;
            const apiKey = config.providerApiKeys?.[effectiveProvider] ?? config.apiKey ?? "";
            const runtime = await runtimeManagerForShutdown.ensureRuntime(config.openClaudePath, {
              provider: effectiveProvider,
              model: config.model,
              baseUrl: config.baseUrl || "",
              apiKey,
              thinkingLevel: config.thinkingLevel,
            });
            target = runtime.target;
          } catch {
            // Fallback: usa grpcTarget se RuntimeManager falhar
          }
        }

        return await grpcClient.sendMessage(
          {
            text: payload.text,
            workspacePath: payload.workspacePath || config.workspacePath,
            protoPath: payload.protoPath || config.protoPath,
            target,
            model: config.sendModelOverGrpc ? (config.model || payload.model || "") : "",
            sendModelOverGrpc: Boolean(config.sendModelOverGrpc),
            permissionMode: config.permissionMode,
            sessionId: payload.sessionId || "zeta-ai-desktop-local"
          },
          askPermissionFor(payload.workspacePath || config.workspacePath),
          sendToolEvent,
          sendTextChunk
        );
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : "Erro ao enviar mensagem para o OpenClaude."
        };
      }
    }
  );
  return {
    shutdown: () => {
      runtimeManagerForShutdown.shutdownAll().catch((err) => {
        console.error("[runtime-shutdown-error]", err);
      });
    }
  };

}
