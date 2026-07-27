import { BookOpenText, Copy, FolderOpen, PencilLine, RefreshCw, Unlink, X } from "lucide-react";

export type SummarySession = {
  id: string;
  title: string;
  summary: string;
  projectPath?: string;
  openClaudePath?: string;
  provider?: string;
  model?: string;
  createdAt: string;
  updatedAt: string;
  messages?: unknown[];
};

type SessionSummaryPanelProps = {
  session: SummarySession | null;
  open: boolean;
  updating?: boolean;
  contextInjected?: boolean;
  onOpen: () => void;
  onClose: () => void;
  onRename: () => void;
  onRefreshSummary: () => void;
  onSelectProject: () => void;
  onUnlinkProject: () => void;
};

function shortDate(value?: string) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "—";
  }
}

function pathName(value?: string) {
  if (!value) return "Nenhum projeto vinculado";
  return value.split(/[\\/]/).filter(Boolean).pop() || value;
}

export function SessionSummaryPanel({
  session,
  open,
  updating,
  contextInjected,
  onOpen,
  onClose,
  onRename,
  onRefreshSummary,
  onSelectProject,
  onUnlinkProject
}: SessionSummaryPanelProps) {
  if (!session) return null;

  const messageCount = Array.isArray(session.messages) ? session.messages.length : 0;

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]" onClick={onClose}>
          <aside
            className="h-full w-full max-w-xl border-l border-white/10 bg-[#080b10]/98 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <BookOpenText size={17} className="text-orange-300" /> Resumo da sessão
                </div>
                <div className="mt-1 truncate text-xs text-zinc-500">
                  {contextInjected ? "Contexto recuperado nesta conversa." : session.summary ? "Resumo pronto para recuperar contexto." : "Resumo ainda não gerado."}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X size={17} />
              </button>
            </div>

            <div className="h-[calc(100%-4rem)] overflow-auto p-5">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-base font-semibold text-zinc-100">{session.title || "Novo chat"}</div>
                    <div className="mt-1 text-xs text-zinc-500">Atualizado em {shortDate(session.updatedAt)} • {messageCount} msg</div>
                  </div>
                  <button
                    type="button"
                    onClick={onRename}
                    className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
                  >
                    <PencilLine size={14} /> Renomear
                  </button>
                </div>

                <div className="mt-4 grid gap-3 text-xs text-zinc-500">
                  <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-zinc-600">Projeto vinculado</div>
                    <div className="truncate text-zinc-300" title={session.projectPath}>{pathName(session.projectPath)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                      <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-zinc-600">Provider</div>
                      <div className="truncate text-zinc-300">{session.provider || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                      <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-zinc-600">Modelo</div>
                      <div className="truncate text-zinc-300" title={session.model}>{session.model || "—"}</div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onRefreshSummary}
                    disabled={updating}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-60"
                  >
                    <RefreshCw size={14} className={updating ? "animate-spin" : ""} /> Atualizar resumo
                  </button>
                  <button
                    type="button"
                    onClick={onSelectProject}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
                  >
                    <FolderOpen size={14} /> Trocar projeto
                  </button>
                  <button
                    type="button"
                    onClick={onUnlinkProject}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-400/20 px-3 py-2 text-xs text-red-200 hover:bg-red-500/10"
                  >
                    <Unlink size={14} /> Desvincular
                  </button>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 bg-black/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-zinc-100">Resumo salvo</div>
                  <button
                    type="button"
                    onClick={() => session.summary && navigator.clipboard?.writeText(session.summary)}
                    disabled={!session.summary}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40"
                  >
                    <Copy size={13} /> Copiar
                  </button>
                </div>
                {session.summary ? (
                  <div className="whitespace-pre-wrap text-sm leading-7 text-zinc-300">{session.summary}</div>
                ) : (
                  <div className="text-sm leading-6 text-zinc-500">
                    O resumo será gerado automaticamente com o histórico local. Use “Atualizar resumo” para consolidar o contexto antes de retomar este chat no futuro.
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
