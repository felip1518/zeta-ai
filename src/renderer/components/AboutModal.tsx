import { Github, Youtube, X } from "lucide-react";

type AboutModalProps = {
  open: boolean;
  onClose: () => void;
};

export function AboutModal({ open, onClose }: AboutModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="mx-4 w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#0f1117] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">Zeta AI Desktop</h2>
            <p className="mt-0.5 text-sm text-zinc-500">v1.1.0</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-5 border-t border-white/[0.06] pt-4">
          <div className="text-sm text-zinc-300">Criado por</div>
          <div className="mt-1 text-base font-medium text-zinc-100">Felip Souza (Zeta)</div>
        </div>

        <div className="mt-4 space-y-2">
          <a
            href="https://github.com/felip1518"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border border-white/[0.06] px-4 py-2.5 text-sm text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
          >
            <Github size={16} />
            <span>github.com/felip1518</span>
          </a>
          <a
            href="https://www.youtube.com/@felip-souza1"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border border-white/[0.06] px-4 py-2.5 text-sm text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
          >
            <Youtube size={16} />
            <span>youtube.com/@felip-souza1</span>
          </a>
        </div>

        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <p className="text-[11px] leading-relaxed text-zinc-600">
            Licença MIT · Copyright © 2026 Felip Souza
          </p>
        </div>
      </div>
    </div>
  );
}
