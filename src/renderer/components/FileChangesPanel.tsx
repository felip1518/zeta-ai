import { AlertTriangle, ExternalLink, FileCode2, GitCompareArrows, RotateCw, Undo2, X } from "lucide-react";
import { Button } from "./Button";

type FileChangeStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict" | "unknown";

export type FileChange = {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
};

type FileChangesPanelProps = {
  changes: FileChange[];
  message?: string;
  loading?: boolean;
  workspacePath?: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onRefresh: () => void;
  onOpenFile: (file: string) => void;
  onUndo: (file: string) => void;
  onViewDiff: (file: string) => void;
};

function statusLabel(status: FileChangeStatus) {
  const labels: Record<FileChangeStatus, string> = {
    modified: "Modificado",
    added: "Adicionado",
    deleted: "Removido",
    renamed: "Renomeado",
    untracked: "Novo",
    conflict: "Conflito",
    unknown: "Alterado"
  };
  return labels[status] || "Alterado";
}

function totals(changes: FileChange[]) {
  return changes.reduce(
    (acc, change) => {
      acc.additions += change.additions || 0;
      acc.deletions += change.deletions || 0;
      return acc;
    },
    { additions: 0, deletions: 0 }
  );
}

function workspaceName(workspacePath?: string) {
  if (!workspacePath) return "Projeto não selecionado";
  const name = workspacePath.split(/[\\/]/).filter(Boolean).pop();
  return name || workspacePath;
}

export function FileChangesPanel({
  changes,
  message,
  loading,
  workspacePath,
  open,
  onOpen,
  onClose,
  onRefresh,
  onOpenFile,
  onUndo,
  onViewDiff
}: FileChangesPanelProps) {
  const total = totals(changes);
  const unreadCount = Math.min(changes.length, 99);

  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        title="Arquivos alterados"
        className="fixed right-0 bottom-44 z-40 flex h-16 w-11 items-center justify-center rounded-l-2xl border border-r-0 border-orange-400/30 bg-[#101318]/95 text-orange-300 shadow-soft backdrop-blur-xl transition hover:border-orange-400/60 hover:bg-[#171a20] hover:text-orange-200"
      >
        <FileCode2 size={18} />
        {unreadCount > 0 && (
          <span className="absolute -left-1 top-2 h-2 w-2 rounded-full bg-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.8)]" />
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]" onClick={onClose}>
          <aside
            className="h-full w-full max-w-2xl border-l border-white/10 bg-[#080b10]/98 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <GitCompareArrows size={17} className="text-orange-300" /> Arquivos alterados
                </div>
                <div className="mt-1 truncate text-xs text-zinc-500">
                  {workspacePath ? `${workspaceName(workspacePath)} • ${message || `${changes.length} arquivo(s) alterado(s).`}` : "Selecione um projeto para acompanhar o Git do chat atual."}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/[0.06] disabled:opacity-60"
                >
                  <RotateCw size={14} className={loading ? "animate-spin" : ""} /> Atualizar
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="h-[calc(100%-4rem)] overflow-auto p-5">
              {!workspacePath ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm leading-6 text-zinc-500">
                  Nenhum projeto selecionado para este chat.
                </div>
              ) : changes.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-black/30 p-5 text-sm leading-6 text-zinc-500">
                  <div className="mb-2 flex items-center gap-2 text-zinc-300">
                    <GitCompareArrows size={16} className="text-orange-300" /> Nenhuma alteração detectada
                  </div>
                  <div>{message || "Sem alterações Git detectadas no projeto atual."}</div>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
                  <div className="mb-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-sm">
                    <span className="font-semibold text-zinc-100">{changes.length} arquivo(s) alterado(s)</span>
                    <span className="text-xs font-medium text-emerald-300">+{total.additions}</span>
                    <span className="text-xs font-medium text-red-300">-{total.deletions}</span>
                  </div>

                  <div className="space-y-2">
                    {changes.map((change) => (
                      <div key={`${change.status}:${change.path}`} className="group flex items-center gap-3 rounded-xl border border-transparent px-3 py-2 hover:border-white/10 hover:bg-white/[0.04]">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/20 text-orange-300">
                          <FileCode2 size={15} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm text-zinc-200">{change.path}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            <span>{statusLabel(change.status)}</span>
                            {change.oldPath && <span>de {change.oldPath}</span>}
                            {change.binary ? (
                              <span>binário</span>
                            ) : (
                              <>
                                <span className="text-emerald-300">+{change.additions}</span>
                                <span className="text-red-300">-{change.deletions}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {change.status === "conflict" && <AlertTriangle size={16} className="text-red-300" />}

                        <div className="flex shrink-0 items-center gap-2 opacity-80 transition group-hover:opacity-100">
                          <button type="button" onClick={() => onViewDiff(change.path)} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]">
                            Ver diff
                          </button>
                          <button type="button" title="Abrir arquivo" onClick={() => onOpenFile(change.path)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-100">
                            <ExternalLink size={14} />
                          </button>
                          <button type="button" title="Desfazer alteração" onClick={() => onUndo(change.path)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-200">
                            <Undo2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

type DiffModalProps = {
  file?: string;
  diff?: string;
  onClose: () => void;
};

export function DiffModal({ file, diff, onClose }: DiffModalProps) {
  if (!file) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-5 backdrop-blur-sm">
      <div className="flex h-[78vh] w-full max-w-6xl flex-col rounded-3xl border border-white/10 bg-[#0b1019] shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100"><GitCompareArrows size={16} className="text-orange-300" /> Diff</div>
            <div className="mt-1 truncate text-xs text-zinc-500">{file}</div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-100">
            <X size={18} />
          </button>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto p-5 text-xs leading-6 text-zinc-300">
          <code>{diff || "Nenhum diff disponível para este arquivo."}</code>
        </pre>
        <div className="flex justify-end border-t border-white/10 px-5 py-4">
          <Button variant="secondary" onClick={onClose}>Fechar</Button>
        </div>
      </div>
    </div>
  );
}
