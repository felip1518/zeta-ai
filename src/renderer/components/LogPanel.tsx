import { X, TerminalSquare } from "lucide-react";

type LogPanelProps = {
  logs: string[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};

export function LogPanel({ logs, open, onOpen, onClose }: LogPanelProps) {
  const unreadCount = Math.min(logs.length, 99);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]" onClick={onClose}>
          <aside
            className="h-full w-full max-w-xl border-l border-white/10 bg-[#080b10]/98 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <TerminalSquare size={17} className="text-orange-300" /> Logs locais
                </div>
                <div className="mt-1 text-xs text-zinc-500">Eventos do processo OpenClaude e da GUI.</div>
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
              <div className="min-h-full rounded-2xl border border-white/10 bg-black/30 p-4 font-mono text-xs leading-5 text-zinc-400">
                {logs.length === 0 ? (
                  <div className="text-zinc-600">Nenhum log ainda.</div>
                ) : (
                  logs.map((line, index) => (
                    <div key={`${line}-${index}`} className="whitespace-pre-wrap break-words border-b border-white/[0.04] py-1 last:border-b-0">
                      {line}
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
