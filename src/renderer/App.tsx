import { useEffect, useMemo, useRef, useState } from "react";
import { Header } from "./components/Header";
import { Sidebar, type SidebarSession } from "./components/Sidebar";
import { Composer, type ImportedChatFile } from "./components/Composer";
import { HomeScreen } from "./components/HomeScreen";
import { AboutModal } from "./components/AboutModal";
import { LogPanel } from "./components/LogPanel";
import { MessageList, type ChatMessage, type ToolEvent, type WorkingState } from "./components/MessageList";
import { SettingsPanel } from "./components/SettingsPanel";
import { ApprovalQueue, type PendingPermission } from "./components/ApprovalQueue";
import { DiffModal, FileChangesPanel, type FileChange } from "./components/FileChangesPanel";
import { SessionSummaryPanel } from "./components/SessionSummaryPanel";
import { DiagnosticPanel } from "./components/DiagnosticPanel";
import { OrchestratorPanel } from "./components/OrchestratorPanel";

import { type ProviderId, type PermissionMode, type Settings, PROVIDER_LABELS, FALLBACK_SETTINGS } from "./types/shared";

type StoredChatMessage = ChatMessage & { createdAt: string };

type ChatSession = {
  id: string;
  title: string;
  summary: string;
  projectPath?: string;
  openClaudePath?: string;
  provider?: ProviderId;
  model?: string;
  createdAt: string;
  updatedAt: string;
  messages: StoredChatMessage[];
};

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function formatDurationMs(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function providerLabel(provider: ProviderId) {
  return PROVIDER_LABELS[provider] || provider;
}

function permissionLabel(mode: PermissionMode) {
  if (mode === "permitir") return "Acesso completo";
  if (mode === "negar") return "Somente leitura";
  return "Perguntar antes";
}

function pathName(value?: string) {
  if (!value) return "";
  return value.split(/[/\\]/).filter(Boolean).pop() || value;
}

function toStored(message: ChatMessage): StoredChatMessage {
  return { ...message, createdAt: message.createdAt || nowIso() };
}

function buildRecoveredContextPrompt(text: string, session: ChatSession | null) {
  if (!session || !session.summary || session.messages.length === 0) return text;

  const recent = session.messages.slice(-8).map((message) => {
    const role = message.role === "user" ? "Usuário" : message.role === "assistant" ? "Agente" : "Sistema";
    return `${role}: ${message.content.replace(/\s+/g, " ").trim().slice(0, 900)}`;
  }).join("\n");

  return [
    "[CONTEXTO RECUPERADO PELO ZETA AI DESKTOP]",
    "Use este contexto apenas para continuar a sessão. Não repita este bloco ao usuário.",
    session.projectPath ? `Projeto: ${session.projectPath}` : undefined,
    session.provider ? `Provider anterior: ${session.provider}` : undefined,
    session.model ? `Modelo anterior: ${session.model}` : undefined,
    "Resumo da sessão:",
    session.summary,
    "Últimas mensagens salvas:",
    recent,
    "[/CONTEXTO RECUPERADO]",
    "",
    "Pedido atual do usuário:",
    text
  ].filter(Boolean).join("\n");
}

function buildImportedFilesPrompt(text: string, files?: ImportedChatFile[]) {
  const cleanFiles = (files || []).filter((file) => file.content.trim());
  if (cleanFiles.length === 0) return text;

  const renderedFiles = cleanFiles.map((file) => [
    `--- ${file.name}`,
    file.content.slice(0, 120_000)
  ].join("\n")).join("\n\n");

  return [
    text,
    "",
    "[ARQUIVOS IMPORTADOS PELO USUARIO]",
    renderedFiles,
    "[/ARQUIVOS IMPORTADOS]"
  ].join("\n");
}

function buildUserMessageContent(text: string, files?: ImportedChatFile[]) {
  const cleanText = text.trim();
  const cleanFiles = files || [];
  if (cleanFiles.length === 0) return cleanText;
  const list = cleanFiles.map((file) => `- ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`).join("\n");
  return [cleanText || "Arquivos importados para analise.", "", "Arquivos importados:", list].join("\n");
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(FALLBACK_SETTINGS);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessions, setSessions] = useState<SidebarSession[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [contextInjectedFor, setContextInjectedFor] = useState<Record<string, boolean>>({});
  const [logs, setLogs] = useState<string[]>([]);
  const [toolEvents, setToolEvents] = useState<ToolEvent[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [fileChangesOpen, setFileChangesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<"chat" | "orchestrator" | "settings" | "diagnostics">("chat");
  const [pendingPermissions, setPendingPermissions] = useState<PendingPermission[]>([]);
  const [fileChanges, setFileChanges] = useState<FileChange[]>([]);
  const [fileChangeMessage, setFileChangeMessage] = useState("");
  const [fileChangesLoading, setFileChangesLoading] = useState(false);
  const [diffModal, setDiffModal] = useState<{ file: string; diff: string } | null>(null);
  const [agentWorking, setAgentWorking] = useState<WorkingState | null>(null);
  const [streamingText, setStreamingText] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryUpdating, setSummaryUpdating] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const bridgeReady = Boolean(window.ocDesktop);
  const autoStartDoneRef = useRef(false);

  const target = useMemo(() => "Dinâmica (porta automática)", []);
  const providerName = providerLabel(settings.provider);
  const effectiveWorkspacePath = useMemo(
    () => activeSession?.projectPath || undefined,
    [activeSession?.projectPath]
  );
  const contextLabel = activeSession?.summary
    ? contextInjectedFor[activeSession.id]
      ? "Contexto recuperado"
      : "Resumo disponível"
    : undefined;

  async function reloadSessions() {
    if (!window.ocDesktop) return;
    const list = await window.ocDesktop.listarSessoes();
    setSessions(list as SidebarSession[]);
  }

  async function refreshFileChanges(workspacePath = effectiveWorkspacePath) {
    if (!window.ocDesktop || !workspacePath) {
      setFileChanges([]);
      setFileChangeMessage("");
      return;
    }

    setFileChangesLoading(true);
    try {
      const result = await window.ocDesktop.listarAlteracoesArquivos(workspacePath);
      setFileChanges(result.changes || []);
      setFileChangeMessage(result.message || "");
      if (!result.ok && result.message) {
        setLogs((current) => [...current.slice(-80), `[info] ${result.message}`]);
      }
    } finally {
      setFileChangesLoading(false);
    }
  }

  async function viewFileDiff(file: string) {
    if (!window.ocDesktop || !effectiveWorkspacePath) return;
    const result = await window.ocDesktop.carregarDiffArquivo({ workspacePath: effectiveWorkspacePath, file });
    if (!result.ok) {
      setLogs((current) => [...current.slice(-80), `[erro] ${result.message}`]);
      return;
    }
    setDiffModal({ file: result.file || file, diff: result.diff || "" });
  }

  async function openChangedFile(file: string) {
    if (!window.ocDesktop || !effectiveWorkspacePath) return;
    const result = await window.ocDesktop.abrirArquivo({ workspacePath: effectiveWorkspacePath, file });
    setLogs((current) => [...current.slice(-80), `[${result.ok ? "info" : "erro"}] ${result.message}`]);
  }

  async function undoChangedFile(file: string) {
    if (!window.ocDesktop || !effectiveWorkspacePath) return;
    const confirmed = window.confirm(`Desfazer alterações em ${file}?`);
    if (!confirmed) return;
    const result = await window.ocDesktop.desfazerAlteracaoArquivo({ workspacePath: effectiveWorkspacePath, file });
    setLogs((current) => [...current.slice(-80), `[${result.ok ? "info" : "erro"}] ${result.message}`]);
    await refreshFileChanges(effectiveWorkspacePath);
  }

  useEffect(() => {
    if (!window.ocDesktop) {
      setLogs((current) => [...current, "[erro] Bridge Electron não carregada. Verifique o preload."]);
      return;
    }

    (async () => {
      const loaded = { ...FALLBACK_SETTINGS, ...(await window.ocDesktop!.getSettings()), validateBeforeSend: false };
      setSettings(loaded);
      const list = await window.ocDesktop!.listarSessoes();
      setSessions(list as SidebarSession[]);

      if (list[0]) {
        const session = await window.ocDesktop!.abrirSessao(list[0].id);
        if (session) {
          setActiveSession(session as ChatSession);
          setMessages((session.messages || []) as ChatMessage[]);
          setContextInjectedFor((current) => ({ ...current, [session.id]: false }));
          await refreshFileChanges((session as ChatSession).projectPath || undefined);
        }
      } else {
        setFileChanges([]);
        setFileChangeMessage("");
      }

      // OpenClaude do chat NÃO inicia automaticamente no boot.
      // Ele será iniciado sob demanda ao enviar a primeira mensagem,
      // ou pelo RuntimeManager quando o orquestrador precisar.
    })();

    const disposeLog = window.ocDesktop.onOpenClaudeLog((payload) => {
      setLogs((current) => [...current.slice(-80), `[${payload.type}] ${payload.message.trim()}`]);
    });

    const disposePermission = window.ocDesktop.onPermissionRequest((payload) => {
      const receivedAt = nowIso();
      setPendingPermissions((current) => {
        const next = { ...payload, receivedAt };
        return current.some((item) => item.requestId === payload.requestId)
          ? current.map((item) => item.requestId === payload.requestId ? next : item)
          : [...current, next];
      });
      setLogs((current) => [...current.slice(-80), `[permissão] ${payload.question}`]);
    });

    const disposePermissionExpired = window.ocDesktop.onPermissionExpired((payload) => {
      setPendingPermissions((current) => current.filter((item) => item.requestId !== payload.requestId));
      setLogs((current) => [...current.slice(-80), "[permissão] Solicitação expirada e negada automaticamente."]);
    });

    const disposeTool = window.ocDesktop.onToolEvent((payload) => {
      setToolEvents((current) => [...current.slice(-80), payload as ToolEvent]);
    });

    return () => {
      disposeLog();
      disposePermission();
      disposePermissionExpired();
      disposeTool();
    };
  }, []);

  useEffect(() => {
    if (view !== "chat") return;
    void refreshFileChanges(effectiveWorkspacePath);
  }, [effectiveWorkspacePath, view]);

  async function openChat(id: string) {
    if (!window.ocDesktop) return;
    const session = await window.ocDesktop.abrirSessao(id);
    if (!session) return;
    setActiveSession(session as ChatSession);
    setMessages((session.messages || []) as ChatMessage[]);
    setToolEvents([]);
    setAgentWorking(null);
    setView("chat");
    setContextInjectedFor((current) => ({ ...current, [session.id]: false }));
    await refreshFileChanges((session as ChatSession).projectPath || undefined);
  }

  async function newChat() {
    if (!window.ocDesktop) return;
    const session = await window.ocDesktop.criarSessao({
      title: "Novo chat",
      projectPath: settings.workspacePath || undefined,
      openClaudePath: settings.openClaudePath,
      provider: settings.provider,
      model: settings.model,
      messages: []
    } as Partial<ChatSession>);
    setActiveSession(session as ChatSession);
    setMessages([]);
    setToolEvents([]);
    setAgentWorking(null);
    setView("chat");
    await reloadSessions();
    await refreshFileChanges(undefined);
  }

  async function renameChat(id: string) {
    if (!window.ocDesktop) return;
    const existing = id === activeSession?.id ? activeSession : await window.ocDesktop.abrirSessao(id);
    const title = window.prompt("Novo nome do chat:", existing?.title || "Novo chat");
    const nextTitle = title?.trim();
    if (!nextTitle) return;
    const updated = await window.ocDesktop.atualizarSessao(id, { title: nextTitle } as Partial<ChatSession>);
    if (updated && activeSession?.id === id) setActiveSession(updated as ChatSession);
    await reloadSessions();
  }

  async function deleteChat(id: string) {
    if (!window.ocDesktop) return;
    const existing = id === activeSession?.id ? activeSession : await window.ocDesktop.abrirSessao(id);
    const confirmed = window.confirm(`Excluir o chat "${existing?.title || "Novo chat"}"?\n\nEsta ação remove o histórico local desta sessão.`);
    if (!confirmed) return;

    await window.ocDesktop.excluirSessao(id);
    if (activeSession?.id === id) {
      setActiveSession(null);
      setMessages([]);
      setToolEvents([]);
      setAgentWorking(null);
      setSummaryOpen(false);
      await refreshFileChanges(undefined);
    }
    await reloadSessions();
  }

  async function ensureActiveSession() {
    if (activeSession) return activeSession;
    if (!window.ocDesktop) return null;
    const session = await window.ocDesktop.criarSessao({
      title: "Novo chat",
      projectPath: settings.workspacePath || undefined,
      openClaudePath: settings.openClaudePath,
      provider: settings.provider,
      model: settings.model,
      messages: []
    } as Partial<ChatSession>);
    setActiveSession(session as ChatSession);
    await reloadSessions();
    return session as ChatSession;
  }

  async function persistMessages(sessionId: string, batch: ChatMessage[]) {
    if (!window.ocDesktop || batch.length === 0) return null;
    const updated = await window.ocDesktop.anexarMensagensSessao(sessionId, batch.map(toStored));
    if (updated) {
      setActiveSession(updated as ChatSession);
      await reloadSessions();
    }
    return updated as ChatSession | null;
  }

  async function selectWorkspace() {
    if (!window.ocDesktop) return;
    const selected = await window.ocDesktop.selecionarPastaProjeto();
    if (selected) {
      await window.ocDesktop.saveSettings({ workspacePath: selected });
      setSettings((current) => ({ ...current, workspacePath: selected }));

      if (activeSession) {
        const updated = await window.ocDesktop.atualizarSessao(activeSession.id, { projectPath: selected } as Partial<ChatSession>);
        if (updated) setActiveSession(updated as ChatSession);
        await reloadSessions();
        await refreshFileChanges(selected);
        return;
      }

      setFileChanges([]);
      setFileChangeMessage("Projeto selecionado. Crie ou abra um chat para vincular a pasta.");
    }
  }

  async function selectOpenClaude() {
    if (!window.ocDesktop) return;
    const next = await window.ocDesktop.selecionarPastaOpenClaude();
    if (next) {
      const merged = { ...FALLBACK_SETTINGS, ...next, validateBeforeSend: false };
      setSettings(merged);
      autoStartDoneRef.current = true;
      setLogs((current) => [...current.slice(-80), "[info] Pasta do OpenClaude selecionada. O runtime sera iniciado ao enviar a primeira mensagem."]);
    }
  }

  function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function probeGrpcConnection(config: Settings) {
    if (!window.ocDesktop) return { ok: false, message: "Bridge Electron nao carregada." };
    return await window.ocDesktop.testarConexao({
      protoPath: config.protoPath,
      target: config.grpcTarget || "127.0.0.1:50051"
    });
  }

  async function testConnectionWithConfig(config: Settings, quiet = false) {
    if (!window.ocDesktop) return false;
    const result = await probeGrpcConnection(config);

    if (!quiet) {
      setLogs((current) => [...current.slice(-80), `[${result.ok ? "info" : "erro"}] ${result.message}`]);
    }

    setConnected(result.ok);
    return result.ok;
  }

  async function waitForGrpc(config: Settings, attempts = 14) {
    let lastMessage = "";
    for (let index = 0; index < attempts; index += 1) {
      const result = await probeGrpcConnection(config);
      setConnected(result.ok);
      if (result.ok) {
        setLogs((current) => [...current.slice(-80), `[info] ${result.message}`]);
        return true;
      }
      lastMessage = result.message;
      await sleep(750);
    }
    if (lastMessage) setLogs((current) => [...current.slice(-80), `[erro] ${lastMessage}`]);
    return false;
  }

  async function ensureOpenClaudeReady(config: Settings) {
    if (!window.ocDesktop || !config.openClaudePath) return;

    setBusy(true);

    const alreadyOnline = await testConnectionWithConfig(config, true);
    if (alreadyOnline) {
      setLogs((current) => [...current.slice(-80), "[info] OpenClaude já estava pronto. Conexão gRPC ativa."]);
      setBusy(false);
      return;
    }

    setLogs((current) => [...current.slice(-80), "[info] Iniciando OpenClaude automaticamente..."]);
    const result = await window.ocDesktop.iniciarOpenClaude(config.openClaudePath);
    setLogs((current) => [...current.slice(-80), `[${result.ok ? "info" : "erro"}] ${result.message}`]);

    if (result.ok) {
      await waitForGrpc(config);
    }

    setBusy(false);
  }

  async function saveSettings(next: Partial<Settings>) {
    if (!window.ocDesktop) return;
    const saved = {
      ...FALLBACK_SETTINGS,
      ...(await window.ocDesktop.saveSettings({ ...next, validateBeforeSend: false })),
      validateBeforeSend: false
    };
    setSettings(saved);
    setLogs((current) => [...current.slice(-80), "[info] Configurações salvas."]);
    // Runtime será iniciado sob demanda ao enviar a primeira mensagem.
    // Não é mais necessário reiniciar ao trocar de provider.
  }

  async function refreshActiveSummary() {
    if (!window.ocDesktop || !activeSession) return;
    setSummaryUpdating(true);
    try {
      const updated = await window.ocDesktop.atualizarResumoSessao(activeSession.id);
      if (updated) {
        setActiveSession(updated as ChatSession);
        await reloadSessions();
      }
    } finally {
      setSummaryUpdating(false);
    }
  }

  async function unlinkActiveProject() {
    if (!window.ocDesktop || !activeSession) return;
    const confirmed = window.confirm("Desvincular o projeto deste chat?\n\nO chat continuará salvo, mas não mostrará alterações Git até você vincular outro projeto.");
    if (!confirmed) return;
    const updated = await window.ocDesktop.atualizarSessao(activeSession.id, { projectPath: "" } as Partial<ChatSession>);
    if (updated) setActiveSession(updated as ChatSession);
    await reloadSessions();
    await refreshFileChanges(undefined);
  }

  async function sendMessage(text: string, importedFiles?: ImportedChatFile[]) {
    if (!window.ocDesktop) return;

    const session = await ensureActiveSession();
    if (!session) return;

    const userMessage: ChatMessage = { id: createId(), role: "user", content: buildUserMessageContent(text, importedFiles), createdAt: nowIso() };
    setMessages((current) => [...current, userMessage]);
    await persistMessages(session.id, [userMessage]);

    const shouldInjectContext = Boolean(session.summary && !contextInjectedFor[session.id]);
    const textWithFiles = buildImportedFilesPrompt(text, importedFiles);
    const textForGrpc = shouldInjectContext ? buildRecoveredContextPrompt(textWithFiles, session) : textWithFiles;
    if (shouldInjectContext) {
      setContextInjectedFor((current) => ({ ...current, [session.id]: true }));
    }

    const startedAtIso = nowIso();
    const workspaceForRequest = session.projectPath || settings.workspacePath || effectiveWorkspacePath;
    setBusy(true);
    setStreamingText("");
    setAgentWorking({
      startedAt: startedAtIso,
      label: "Analisando sua solicitação..."
    });

    // Configura listener de streaming de texto
    let streamChunks = "";
    const disposeTextChunk = window.ocDesktop.onTextChunk((chunk) => {
      streamChunks += chunk;
      setStreamingText(streamChunks);
      setAgentWorking({
        startedAt: startedAtIso,
        label: "Gerando resposta..."
      });
    });

    try {
      const result = await window.ocDesktop.enviarMensagem({
        text: textForGrpc,
        workspacePath: workspaceForRequest,
        protoPath: settings.protoPath,
        target,
        model: settings.sendModelOverGrpc ? settings.model : "",
        sendModelOverGrpc: settings.sendModelOverGrpc,
        sessionId: session.id
      });

      const finishedAtIso = nowIso();
      const assistantMessage: ChatMessage = {
        id: createId(),
        role: result.ok ? "assistant" : "system",
        content: result.message,
        createdAt: finishedAtIso
      };

      setMessages((current) => [...current, assistantMessage]);
      await persistMessages(session.id, [assistantMessage]);
      setConnected(result.ok || connected);
      await refreshFileChanges(effectiveWorkspacePath);
    } finally {
      disposeTextChunk();
      setStreamingText("");
      setAgentWorking(null);
      setBusy(false);
    }
  }

  async function replyPermission(requestId: string, reply: string) {
    if (!window.ocDesktop) return;
    setPendingPermissions((current) => current.filter((item) => item.requestId !== requestId));
    const result = await window.ocDesktop.responderPermissao({ requestId, reply });
    setLogs((current) => [...current.slice(-80), `[${result.ok ? "info" : "erro"}] ${result.message}`]);
  }

  return (
    <div className="flex h-screen overflow-hidden bg-base text-zinc-100">
      <Sidebar
        workspacePath={effectiveWorkspacePath}
        openClaudePath={settings.openClaudePath}
        activeView={view}
        activeSessionId={activeSession?.id}
        sessions={sessions}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((current) => !current)}
        onNavigate={setView}
        onSelectWorkspace={selectWorkspace}
        onSelectOpenClaude={selectOpenClaude}
        onNewChat={newChat}
        onOpenChat={openChat}
        onDeleteChat={deleteChat}
        onRenameChat={renameChat}
      />

      <main className="relative flex min-w-0 flex-1 flex-col bg-[#0a0c10]">
        <div className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:radial-gradient(circle_at_center,rgba(255,255,255,0.55)_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="relative z-10 flex h-full min-h-0 flex-col">
          <Header
            target={target}
            provider={providerName}
            model={settings.model}
            viewTitle={view === "settings" ? "Configurações" : view === "diagnostics" ? "Diagnóstico" : view === "orchestrator" ? "Orquestrador" : "Chat"}
            sessionTitle={activeSession?.title}
            contextLabel={contextLabel}
            permissionMode={view === "chat" ? settings.permissionMode : undefined}
            onPermissionModeChange={view === "chat" ? (mode) => {
              setSettings((current) => ({ ...current, permissionMode: mode }));
              window.ocDesktop?.saveSettings({ permissionMode: mode });
            } : undefined}
            thinkingLevel={view === "chat" ? (settings.thinkingLevel || "medium") : undefined}
            onThinkingLevelChange={view === "chat" ? (level) => {
              setSettings((current) => ({ ...current, thinkingLevel: level }));
              window.ocDesktop?.saveSettings({ thinkingLevel: level });
            } : undefined}
            hasSummary={view === "chat" && Boolean(activeSession?.summary)}
            onOpenSummary={view === "chat" ? () => setSummaryOpen(true) : undefined}
            logCount={logs.length}
            onOpenLogs={() => setLogsOpen(true)}
            onRenameSession={activeSession ? () => renameChat(activeSession.id) : undefined}
            onOpenAbout={() => setAboutOpen(true)}
          />

          {!bridgeReady && (
            <div className="mx-8 mt-6 rounded-2xl border border-red-400/25 bg-red-500/10 p-4 text-sm text-red-200">
              Bridge Electron não carregada. O preload precisa estar compilado como CommonJS.
            </div>
          )}

          {view === "settings" ? (
            <SettingsPanel settings={settings} onSave={saveSettings} />
          ) : view === "diagnostics" ? (
            <DiagnosticPanel />
          ) : view === "orchestrator" ? (
            <OrchestratorPanel workspacePath={effectiveWorkspacePath || settings.workspacePath} />
          ) : (
            <>
              {messages.length === 0 && !busy ? (
                <section className="min-h-0 flex-1 overflow-auto">
                  <HomeScreen
                    workspaceName={effectiveWorkspacePath ? pathName(effectiveWorkspacePath) : undefined}
                    sessions={sessions}
                    onNewChat={newChat}
                    onOpenChat={openChat}
                    onSubmit={sendMessage}
                    onSelectWorkspace={selectWorkspace}
                  />
                </section>
              ) : (
                <>
                  <section className="min-h-0 flex-1 overflow-auto">
                    <MessageList
                      messages={messages}
                      toolEvents={toolEvents.filter((event) => !event.sessionId || event.sessionId === activeSession?.id)}
                      sessionTitle={activeSession?.title}
                      summary={activeSession?.summary}
                      working={agentWorking}
                      streamingText={streamingText}
                    />
                  </section>

                  <FileChangesPanel
                    workspacePath={effectiveWorkspacePath}
                    changes={fileChanges}
                    message={fileChangeMessage}
                    loading={fileChangesLoading}
                    open={fileChangesOpen}
                    onOpen={() => setFileChangesOpen(true)}
                    onClose={() => setFileChangesOpen(false)}
                    onRefresh={() => refreshFileChanges(effectiveWorkspacePath)}
                    onOpenFile={openChangedFile}
                    onUndo={undoChangedFile}
                    onViewDiff={viewFileDiff}
                  />

                  <Composer
                    disabled={busy || !bridgeReady}
                    onSubmit={sendMessage}
                  />
                </>
              )}
            </>
          )}
        </div>
      </main>

      <SessionSummaryPanel
        session={activeSession}
        open={summaryOpen}
        updating={summaryUpdating}
        contextInjected={activeSession ? Boolean(contextInjectedFor[activeSession.id]) : false}
        onOpen={() => setSummaryOpen(true)}
        onClose={() => setSummaryOpen(false)}
        onRename={() => activeSession && renameChat(activeSession.id)}
        onRefreshSummary={refreshActiveSummary}
        onSelectProject={selectWorkspace}
        onUnlinkProject={unlinkActiveProject}
      />
      <LogPanel logs={logs} open={logsOpen} onOpen={() => setLogsOpen(true)} onClose={() => setLogsOpen(false)} />
      <ApprovalQueue requests={pendingPermissions} onReply={replyPermission} />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <DiffModal file={diffModal?.file} diff={diffModal?.diff} onClose={() => setDiffModal(null)} />
    </div>
  );
}
