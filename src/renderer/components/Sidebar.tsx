import { type ReactNode, useEffect, useMemo } from "react";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Folder,
  Layers,
  MessageSquarePlus,
  PencilLine,
  Search,
  Settings,
  Terminal,
  Trash2,
  Wrench,
  Workflow,
  Zap
} from "lucide-react";
import { Button } from "./Button";

type ViewMode = "chat" | "orchestrator" | "settings" | "diagnostics";

export type SidebarSession = {
  id: string;
  title: string;
  summary: string;
  updatedAt: string;
  messageCount: number;
  lastMessage?: string;
};

type SidebarProps = {
  workspacePath?: string;
  openClaudePath?: string;
  activeView: ViewMode;
  activeSessionId?: string;
  sessions: SidebarSession[];
  collapsed?: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (view: ViewMode) => void;
  onSelectWorkspace: () => void;
  onSelectOpenClaude: () => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string) => void;
};

function pathName(value?: string) {
  if (!value) return "Nao selecionado";
  return value.split(/[/\\]/).filter(Boolean).pop() || value;
}

function dateGroup(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Outros";
  const delta = Date.now() - date.getTime();
  const day = 24 * 60 * 60 * 1000;
  if (delta < day) return "Hoje";
  if (delta < day * 2) return "Ontem";
  if (delta < day * 7) return `${Math.round(delta / day)} dias atras`;
  if (delta < day * 30) return "Esta semana";
  return "Mais antigos";
}

function groupSessions(sessions: SidebarSession[]) {
  const groups = new Map<string, SidebarSession[]>();
  const order = ["Hoje", "Ontem", "2 dias atras", "3 dias atras", "4 dias atras", "5 dias atras", "6 dias atras", "Esta semana", "Mais antigos"];

  for (const session of sessions) {
    const label = dateGroup(session.updatedAt);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(session);
  }

  return [...groups.entries()].sort(([a], [b]) => {
    const ai = order.indexOf(a);
    const bi = order.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

const NAV_BOTTOM = [
  { id: "diagnostics" as ViewMode, icon: Wrench, label: "Diagnostico" },
  { id: "settings" as ViewMode, icon: Settings, label: "Configuracoes" }
] as const;

function NavItem({
  active,
  children,
  onClick,
  collapsed,
  title,
  disabled
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
  collapsed?: boolean;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`group flex w-full items-center gap-3 rounded-xl text-left transition ${
        collapsed ? "h-10 justify-center px-0 py-0" : "px-3 py-2"
      } ${
        disabled
          ? "cursor-not-allowed opacity-30"
          : active
            ? "bg-orange-400/8 text-orange-200"
            : "text-zinc-500 hover:bg-white/[0.03] hover:text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

function IconBtn({
  active,
  title,
  children,
  onClick,
  disabled
}: {
  active?: boolean;
  title: string;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
        disabled
          ? "cursor-not-allowed opacity-30"
          : active
            ? "bg-orange-400/10 text-orange-300"
            : "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

function SessionCard({
  session,
  active,
  onOpen,
  onRename,
  onDelete
}: {
  session: SidebarSession;
  active: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`group rounded-xl transition ${
        active
          ? "bg-orange-400/8 border border-orange-400/15"
          : "border border-transparent hover:bg-white/[0.03]"
      }`}
    >
      <button type="button" onClick={onOpen} className="block w-full px-3 py-2.5 text-left">
        <div className={`truncate text-sm font-medium ${active ? "text-orange-100" : "text-zinc-300"}`}>
          {session.title}
        </div>
        {session.lastMessage && (
          <div className="mt-1 truncate text-xs text-zinc-500">{session.lastMessage.slice(0, 80)}</div>
        )}
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-600">
          <Clock3 size={11} />
          <span>{session.messageCount} msg</span>
        </div>
      </button>

      <div className="flex items-center gap-1 border-t border-white/[0.04] px-3 py-1.5 opacity-0 transition group-hover:opacity-100">
        <button
          type="button"
          title="Renomear chat"
          onClick={onRename}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
        >
          <PencilLine size={12} /> Renomear
        </button>
        <button
          type="button"
          title="Excluir chat"
          onClick={onDelete}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-500 transition hover:bg-red-500/10 hover:text-red-300"
        >
          <Trash2 size={12} /> Excluir
        </button>
      </div>
    </div>
  );
}

export function Sidebar({
  workspacePath,
  openClaudePath,
  activeView,
  activeSessionId,
  sessions,
  collapsed = false,
  onToggleCollapsed,
  onNavigate,
  onSelectWorkspace,
  onSelectOpenClaude,
  onNewChat,
  onOpenChat,
  onDeleteChat,
  onRenameChat
}: SidebarProps) {
  const grouped = useMemo(() => groupSessions(sessions), [sessions]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      const target = e.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      switch (e.key) {
        case "n":
        case "N":
          e.preventDefault();
          onNewChat();
          break;
        case "b":
        case "B":
          e.preventDefault();
          onToggleCollapsed();
          break;
        case "[":
          e.preventDefault();
          if (!sessions.length) return;
          {
            const idx = sessions.findIndex((session) => session.id === activeSessionId);
            const prev = sessions[idx - 1] ?? sessions[sessions.length - 1];
            onOpenChat(prev.id);
          }
          break;
        case "]":
          e.preventDefault();
          if (!sessions.length) return;
          {
            const idx = sessions.findIndex((session) => session.id === activeSessionId);
            const next = sessions[idx + 1] ?? sessions[0];
            onOpenChat(next.id);
          }
          break;
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [sessions, activeSessionId, onNewChat, onToggleCollapsed, onOpenChat]);

  if (collapsed) {
    return (
      <aside className="flex h-screen w-[68px] shrink-0 flex-col items-center border-r border-white/[0.06] bg-[#080a0d] px-2 py-4 text-sm transition-[width] duration-200">
        <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/10 text-orange-300 ring-1 ring-orange-400/20">
          <Zap size={16} />
        </div>

        <button
          type="button"
          title="Expandir menu lateral (Ctrl+B)"
          onClick={onToggleCollapsed}
          className="mb-4 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-white/[0.04] hover:text-zinc-300"
        >
          <ChevronRight size={15} />
        </button>

        <div className="flex w-full flex-col items-center gap-1.5 border-t border-white/[0.05] pt-4">
          <IconBtn active={activeView === "chat"} title="Novo chat (Ctrl+N)" onClick={onNewChat}>
            <MessageSquarePlus size={16} />
          </IconBtn>
          <IconBtn active={activeView === "orchestrator"} title="Orquestrador" onClick={() => onNavigate("orchestrator")}>
            <Workflow size={16} />
          </IconBtn>
          <IconBtn title="Pesquisar - em breve" disabled>
            <Search size={16} />
          </IconBtn>
        </div>

        <div className="mt-3 flex w-full flex-col items-center gap-1.5 border-t border-white/[0.05] pt-4">
          <IconBtn title={`Projeto: ${pathName(workspacePath)}`} onClick={onSelectWorkspace}>
            <Folder size={16} />
          </IconBtn>
          <IconBtn title={`OpenClaude: ${pathName(openClaudePath)}`} onClick={onSelectOpenClaude}>
            <Terminal size={16} />
          </IconBtn>
        </div>

        <div className="mt-auto flex w-full flex-col items-center gap-1.5 border-t border-white/[0.05] pt-4">
          {NAV_BOTTOM.map(({ id, icon: Icon, label }) => (
            <IconBtn key={id} active={activeView === id} title={label} onClick={() => onNavigate(id)}>
              <Icon size={16} />
            </IconBtn>
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex h-screen w-[330px] shrink-0 flex-col border-r border-white/[0.06] bg-[#080a0d] text-sm transition-[width] duration-200">
      {/* Header */}
      <div className="border-b border-white/[0.05] px-5 py-5">
        <div className="mb-1 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/10 text-orange-300 ring-1 ring-orange-400/20">
            <Zap size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold text-zinc-100">Zeta AI</div>
            <div className="truncate text-[11px] text-zinc-500">Desktop · v1.1.0</div>
          </div>
          <button
            type="button"
            title="Recolher menu lateral (Ctrl+B)"
            onClick={onToggleCollapsed}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-white/[0.04] hover:text-zinc-300"
          >
            <ChevronLeft size={16} />
          </button>
        </div>
      </div>

      {/* Workspace */}
      <div className="space-y-2 border-b border-white/[0.05] px-4 py-4">
        <div className="px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">
          Workspace
        </div>
        <button
          type="button"
          onClick={onSelectWorkspace}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-white/[0.04]"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.03] text-zinc-400">
            <Folder size={15} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-zinc-300">
              {pathName(workspacePath)}
            </div>
            <div className="truncate text-[11px] text-zinc-600">
              {workspacePath || "Nenhum projeto selecionado"}
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={onSelectOpenClaude}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.04]"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.03] text-zinc-400">
            <Terminal size={15} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] text-zinc-400">
              {pathName(openClaudePath)}
            </div>
            <div className="truncate text-[11px] text-zinc-600">OpenClaude</div>
          </div>
        </button>
      </div>

      {/* Navigation */}
      <div className="space-y-0.5 px-3 py-3">
        <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">
          Menu
        </div>
        <NavItem active={activeView === "chat"} onClick={onNewChat} title="Novo chat (Ctrl+N)">
          <MessageSquarePlus size={15} />
          <span>Novo chat</span>
          <span className="ml-auto text-[10px] text-zinc-700">Ctrl+N</span>
        </NavItem>
        <NavItem active={activeView === "orchestrator"} onClick={() => onNavigate("orchestrator")} title="Orquestrador">
          <Workflow size={15} />
          <span>Orquestrador</span>
        </NavItem>
        <NavItem disabled title="Pesquisar - em breve">
          <Search size={15} />
          <span>Pesquisar</span>
          <span className="ml-auto rounded-full bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-600">breve</span>
        </NavItem>
      </div>

      {/* Chat List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">
            Conversas
          </span>
          <button
            type="button"
            title="Novo chat (Ctrl+N)"
            className="rounded-lg p-1 text-zinc-600 transition hover:bg-white/[0.04] hover:text-zinc-300"
            onClick={onNewChat}
          >
            <MessageSquarePlus size={14} />
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.06] p-4 text-center text-xs text-zinc-600">
            Nenhuma conversa ainda.<br />
            Envie uma mensagem para começar.
          </div>
        ) : (
          <div className="space-y-4">
            {grouped.map(([label, group]) => (
              <div key={label}>
                <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-700">
                  {label}
                </div>
                <div className="space-y-1">
                  {group.map((session) => (
                    <SessionCard
                      key={session.id}
                      session={session}
                      active={session.id === activeSessionId}
                      onOpen={() => onOpenChat(session.id)}
                      onRename={() => onRenameChat(session.id)}
                      onDelete={() => onDeleteChat(session.id)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom */}
      <div className="border-t border-white/[0.05] p-3">
        <nav className="space-y-0.5">
          {NAV_BOTTOM.map(({ id, icon: Icon, label }) => (
            <NavItem key={id} active={activeView === id} onClick={() => onNavigate(id)} title={label}>
              <Icon size={15} />
              <span>{label}</span>
            </NavItem>
          ))}
        </nav>
        <div className="mt-2 rounded-xl bg-white/[0.02] px-3 py-2 text-[11px] leading-relaxed text-zinc-600">
          <span className="text-zinc-500">Ctrl+N</span> novo · <span className="text-zinc-500">Ctrl+B</span> menu
        </div>
      </div>
    </aside>
  );
}
