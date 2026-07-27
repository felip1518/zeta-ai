import { contextBridge, ipcRenderer } from "electron";
import type { ChatSession, StoredChatMessage } from "./types";

contextBridge.exposeInMainWorld("ocDesktop", {
  appInfo: () => ipcRenderer.invoke("app:info"),

  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (payload: Record<string, unknown>) => ipcRenderer.invoke("settings:save", payload),

  listarModelosProvider: (payload?: Record<string, unknown>) => ipcRenderer.invoke("provider:models", payload),
  validarProvider: (payload?: Record<string, unknown>) => ipcRenderer.invoke("provider:validate", payload),

  diagnosticarAmbiente: () => ipcRenderer.invoke("diagnostics:run"),
  corrigirPortaGrpc: () => ipcRenderer.invoke("diagnostics:kill-port"),
  limparLocksTravadosOrquestrador: () => ipcRenderer.invoke("diagnostics:clear-stale-locks"),

  listarSessoes: () => ipcRenderer.invoke("sessions:list"),
  criarSessao: (payload?: Partial<ChatSession>) => ipcRenderer.invoke("sessions:create", payload),
  abrirSessao: (id: string) => ipcRenderer.invoke("sessions:get", id),
  atualizarSessao: (id: string, patch: Partial<ChatSession>) => ipcRenderer.invoke("sessions:update", id, patch),
  anexarMensagensSessao: (id: string, messages: StoredChatMessage[]) => ipcRenderer.invoke("sessions:append-messages", id, messages),
  atualizarResumoSessao: (id: string) => ipcRenderer.invoke("sessions:refresh-summary", id),
  excluirSessao: (id: string) => ipcRenderer.invoke("sessions:delete", id),

  listarAlteracoesArquivos: (workspacePath?: string) => ipcRenderer.invoke("files:list-changes", workspacePath),
  carregarDiffArquivo: (payload: { workspacePath?: string; file: string }) => ipcRenderer.invoke("files:diff", payload),
  abrirArquivo: (payload: { workspacePath?: string; file: string }) => ipcRenderer.invoke("files:open", payload),
  desfazerAlteracaoArquivo: (payload: { workspacePath?: string; file: string }) => ipcRenderer.invoke("files:undo", payload),

  selecionarPastaProjeto: () => ipcRenderer.invoke("workspace:select-folder"),
  selecionarPastaOpenClaude: () => ipcRenderer.invoke("openclaude:select-folder"),

  iniciarOpenClaude: (openClaudePath?: string) => ipcRenderer.invoke("openclaude:start", openClaudePath),
  pararOpenClaude: () => ipcRenderer.invoke("openclaude:stop"),
  testarConexao: (payload?: { protoPath?: string; target?: string }) => ipcRenderer.invoke("openclaude:test", payload),

  enviarMensagem: (payload: {
    text: string;
    workspacePath?: string;
    protoPath?: string;
    target?: string;
    model?: string;
    sendModelOverGrpc?: boolean;
    sessionId?: string;
  }) => ipcRenderer.invoke("openclaude:send-message", payload),

  responderPermissao: (payload: { requestId: string; reply: string }) => ipcRenderer.invoke("permission:respond", payload),

  listarRegrasPermissao: () => ipcRenderer.invoke("permission:rules:list"),
  limparRegrasPermissao: () => ipcRenderer.invoke("permission:rules:clear"),
  listarHistoricoPermissoes: () => ipcRenderer.invoke("permission:history:list"),

  criarPlanoOrquestrador: (payload: Record<string, unknown>) => ipcRenderer.invoke("orchestrator:create-plan", payload),
  aprovarPlanoOrquestrador: (payload: { planId: string }) => ipcRenderer.invoke("orchestrator:approve-plan", payload),
  listarTarefasOrquestrador: (payload?: { status?: string }) => ipcRenderer.invoke("orchestrator:list-tasks", payload),
  carregarTarefaOrquestrador: (payload: { taskId: string }) => ipcRenderer.invoke("orchestrator:get-task", payload),
  iniciarTarefaOrquestrador: (payload: { planId: string }) => ipcRenderer.invoke("orchestrator:start-task", payload),
  cancelarExecucaoOrquestrador: (payload: { taskId?: string; runId?: string }) => ipcRenderer.invoke("orchestrator:cancel-run", payload),
  executarTarefaUnicaOrquestrador: (payload: { taskId: string }) => ipcRenderer.invoke("orchestrator:execute-single-task", payload),
  atualizarModeloTarefaOrquestrador: (payload: { taskId: string; provider?: string; model?: string }) => ipcRenderer.invoke("orchestrator:update-task-model", payload),
  limparQuadroOrquestrador: () => ipcRenderer.invoke("orchestrator:clear-board"),
  listarBenchmarksOrquestrador: (payload?: { projectPath?: string; taskType?: string }) => ipcRenderer.invoke("orchestrator:list-benchmarks", payload),
  carregarUsoOrquestrador: (payload?: { projectPath?: string }) => ipcRenderer.invoke("orchestrator:usage-dashboard", payload),

  onOpenClaudeLog: (callback: (payload: { type: string; message: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { type: string; message: string }) => callback(payload);
    ipcRenderer.on("openclaude:log", listener);
    return () => ipcRenderer.removeListener("openclaude:log", listener);
  },

  onPermissionRequest: (callback: (payload: { requestId: string; promptId: string; question: string; type: number | string; toolName?: string; toolUseId?: string; argumentsJson?: string; risk?: any; command?: string; canRemember?: boolean }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { requestId: string; promptId: string; question: string; type: number | string; toolName?: string; toolUseId?: string; argumentsJson?: string; risk?: any; command?: string; canRemember?: boolean }
    ) => callback(payload);
    ipcRenderer.on("openclaude:permission-request", listener);
    return () => ipcRenderer.removeListener("openclaude:permission-request", listener);
  },

  onPermissionExpired: (callback: (payload: { requestId: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { requestId: string }) => callback(payload);
    ipcRenderer.on("openclaude:permission-expired", listener);
    return () => ipcRenderer.removeListener("openclaude:permission-expired", listener);
  },

  onToolEvent: (callback: (payload: {
    id: string;
    sessionId?: string;
    kind: string;
    toolName: string;
    status: string;
    title: string;
    summary?: string;
    details?: string;
    createdAt: string;
    completedAt?: string;
  }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on("openclaude:tool-event", listener);
    return () => ipcRenderer.removeListener("openclaude:tool-event", listener);
  },

  onTextChunk: (callback: (chunk: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, chunk: string) => callback(chunk);
    ipcRenderer.on("openclaude:text-chunk", listener);
    return () => ipcRenderer.removeListener("openclaude:text-chunk", listener);
  }
});
