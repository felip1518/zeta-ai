import { BookOpenText, Brain, ChevronDown, Info, PencilLine, Server, ShieldCheck, TerminalSquare, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type HeaderProps = {
  target: string;
  provider: string;
  model: string;
  viewTitle: string;
  sessionTitle?: string;
  contextLabel?: string;
  connected?: boolean;
  permissionLabel?: string;
  permissionMode?: "perguntar" | "negar" | "permitir";
  onPermissionModeChange?: (mode: "perguntar" | "negar" | "permitir") => void;
  thinkingLevel?: "off" | "low" | "medium" | "high" | "max";
  onThinkingLevelChange?: (level: "off" | "low" | "medium" | "high" | "max") => void;
  hasSummary?: boolean;
  onOpenSummary?: () => void;
  logCount?: number;
  onOpenLogs?: () => void;
  onRenameSession?: () => void;
  onOpenAbout?: () => void;
};

const PERMISSION_MODES = [
  { value: "permitir" as const, label: "Acesso completo", short: "Permitir" },
  { value: "perguntar" as const, label: "Perguntar antes", short: "Perguntar" },
  { value: "negar" as const, label: "Somente leitura", short: "Negar" }
];

const THINKING_LEVELS = [
  { value: "off" as const, label: "Rápido", icon: Zap },
  { value: "low" as const, label: "Baixo", icon: Brain },
  { value: "medium" as const, label: "Normal", icon: Brain },
  { value: "high" as const, label: "Profundo", icon: Brain },
  { value: "max" as const, label: "Máximo", icon: Brain }
];

function ConnectionDot({ connected }: { connected?: boolean }) {
  if (connected === undefined) return null;
  return (
    <span
      title={connected ? "gRPC conectado" : "gRPC desconectado"}
      className={`relative flex h-2 w-2 shrink-0 items-center justify-center`}
    >
      {connected && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
      )}
      <span
        className={`relative inline-flex h-2 w-2 rounded-full ${
          connected ? "bg-emerald-400" : "bg-red-400"
        }`}
      />
    </span>
  );
}

export function Header({
  target,
  provider,
  model,
  viewTitle,
  sessionTitle,
  contextLabel,
  connected,
  permissionLabel,
  permissionMode,
  onPermissionModeChange,
  thinkingLevel = "medium",
  onThinkingLevelChange,
  hasSummary,
  onOpenSummary,
  logCount = 0,
  onOpenLogs,
  onRenameSession,
  onOpenAbout
}: HeaderProps) {
  const [permOpen, setPermOpen] = useState(false);
  const [thinkOpen, setThinkOpen] = useState(false);
  const permRef = useRef<HTMLDivElement>(null);
  const thinkRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!permOpen && !thinkOpen) return;
    function handleClick(e: MouseEvent) {
      if (permRef.current && !permRef.current.contains(e.target as Node)) setPermOpen(false);
      if (thinkRef.current && !thinkRef.current.contains(e.target as Node)) setThinkOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [permOpen, thinkOpen]);

  const currentPerm = PERMISSION_MODES.find((m) => m.value === permissionMode);
  const currentThink = THINKING_LEVELS.find((l) => l.value === thinkingLevel);
  const ThinkIcon = currentThink?.icon ?? Brain;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#0a0c10]/90 px-6 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2 text-base font-semibold text-zinc-100">
          <span>{viewTitle}</span>
          {sessionTitle && (
            <span className="truncate text-sm font-normal text-zinc-500">/ {sessionTitle}</span>
          )}
          {onRenameSession && sessionTitle && (
            <button
              type="button"
              onClick={onRenameSession}
              title="Renomear chat"
              className="ml-1 flex h-6 w-6 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-white/[0.06] hover:text-zinc-300"
            >
              <PencilLine size={12} />
            </button>
          )}
          {contextLabel && (
            <span className="ml-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
              {contextLabel}
            </span>
          )}
        </div>
      </div>

      {/* Right side: controls + connection info */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Permission mode dropdown */}
        {onPermissionModeChange && (
          <div className="relative" ref={permRef}>
            <button
              type="button"
              onClick={() => setPermOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
              title={currentPerm?.label}
            >
              <ShieldCheck size={13} />
              <span>{currentPerm?.short ?? "Perguntar"}</span>
              <ChevronDown size={10} className={`transition-transform ${permOpen ? "rotate-180" : ""}`} />
            </button>
            {permOpen && (
              <div className="absolute right-0 top-full z-50 mt-1 w-44 rounded-xl border border-white/[0.08] bg-[#14161c] py-1 shadow-xl">
                {PERMISSION_MODES.map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => {
                      onPermissionModeChange(mode.value);
                      setPermOpen(false);
                    }}
                    className={`flex w-full flex-col px-3 py-2 text-left transition hover:bg-white/[0.04] ${
                      permissionMode === mode.value ? "text-orange-200" : "text-zinc-400"
                    }`}
                  >
                    <span className="text-xs font-medium">{mode.short}</span>
                    <span className="text-[11px] text-zinc-600">{mode.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Thinking level dropdown */}
        {onThinkingLevelChange && (
          <div className="relative" ref={thinkRef}>
            <button
              type="button"
              onClick={() => setThinkOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
              title={currentThink?.label}
            >
              <ThinkIcon size={13} className={thinkingLevel === "off" ? "text-amber-400" : "text-amber-300"} />
              <span>{currentThink?.label ?? "Normal"}</span>
              <ChevronDown size={10} className={`transition-transform ${thinkOpen ? "rotate-180" : ""}`} />
            </button>
            {thinkOpen && (
              <div className="absolute right-0 top-full z-50 mt-1 w-40 rounded-xl border border-white/[0.08] bg-[#14161c] py-1 shadow-xl">
                {THINKING_LEVELS.map((level) => (
                  <button
                    key={level.value}
                    type="button"
                    onClick={() => {
                      onThinkingLevelChange(level.value);
                      setThinkOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-white/[0.04] ${
                      thinkingLevel === level.value ? "text-amber-200" : "text-zinc-400"
                    }`}
                  >
                    <level.icon size={13} />
                    <span className="text-xs font-medium">{level.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mx-1 h-5 w-px bg-white/[0.06]" />

        {/* Summary + Logs toggle buttons */}
        {onOpenSummary && (
          <button
            type="button"
            onClick={onOpenSummary}
            title="Resumo da sessão"
            className="relative flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.04] hover:text-zinc-300"
          >
            <BookOpenText size={15} />
            {hasSummary && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        )}
        {onOpenLogs && (
          <button
            type="button"
            onClick={onOpenLogs}
            title="Logs locais"
            className="relative flex h-8 w-8 items-center justify-center rounded-lg font-mono text-sm text-zinc-500 transition hover:bg-white/[0.04] hover:text-zinc-300"
          >
            &gt;_
            {logCount > 0 && (
              <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-orange-400" />
            )}
          </button>
        )}

        <div className="mx-1 h-5 w-px bg-white/[0.06]" />

        {/* About button */}
        {onOpenAbout && (
          <button
            type="button"
            onClick={onOpenAbout}
            title="Sobre o Zeta AI Desktop"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.04] hover:text-zinc-300"
          >
            <Info size={15} />
          </button>
        )}

        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
          <ConnectionDot connected={connected} />
          <span className="text-zinc-600">{provider}</span>
          <span className="text-zinc-700">·</span>
          <span className="text-zinc-600">{model}</span>
        </span>
      </div>
    </header>
  );
}
