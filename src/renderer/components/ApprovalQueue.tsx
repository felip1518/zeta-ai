import { useState } from "react";
import { AlertTriangle, Check, Clock3, Info, Save, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { Button } from "./Button";

export type PendingPermission = {
  requestId: string;
  promptId: string;
  question: string;
  type: number | string;
  toolName?: string;
  toolUseId?: string;
  argumentsJson?: string;
  risk?: {
    level: "baixo" | "medio" | "alto";
    title: string;
    reason: string;
    command?: string;
    canRemember: boolean;
  };
  command?: string;
  canRemember?: boolean;
  receivedAt?: string;
};

type ApprovalQueueProps = {
  requests: PendingPermission[];
  onReply: (requestId: string, reply: string) => void;
};

function riskStyles(level?: string) {
  if (level === "alto") {
    return {
      icon: <ShieldAlert size={18} />,
      label: "Risco alto",
      box: "border-red-400/30 bg-red-500/10 text-red-200",
      badge: "border-red-400/30 bg-red-500/10 text-red-200"
    };
  }
  if (level === "medio") {
    return {
      icon: <AlertTriangle size={18} />,
      label: "Risco medio",
      box: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100",
      badge: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100"
    };
  }
  return {
    icon: <ShieldCheck size={18} />,
    label: "Risco baixo",
    box: "border-emerald-400/25 bg-emerald-500/10 text-emerald-100",
    badge: "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
  };
}
function isInfoRequest(request: PendingPermission) {
  return Number(request.type) === 1 || String(request.type) === "REQUEST_INFORMATION";
}

function formatTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function PermissionCard({ request, onReply }: { request: PendingPermission; onReply: (requestId: string, reply: string) => void }) {
  const [customReply, setCustomReply] = useState("");
  const infoRequest = isInfoRequest(request);
  const risk = request.risk;
  const styles = riskStyles(risk?.level);
  const command = request.command || risk?.command;
  const canRemember = Boolean(request.canRemember ?? risk?.canRemember) && risk?.level !== "alto" && !infoRequest;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111318] p-4 shadow-soft">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${infoRequest ? "border-blue-400/20 bg-blue-500/10 text-blue-200" : styles.badge}`}>
            {infoRequest ? <Info size={18} /> : styles.icon}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="truncate text-sm font-semibold text-zinc-100">{request.toolName || "Permissao"}</div>
              {!infoRequest && <span className={`rounded-full border px-2 py-0.5 text-[11px] ${styles.badge}`}>{risk?.title || styles.label}</span>}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-600">
              <Clock3 size={12} /> {formatTime(request.receivedAt)}
            </div>
          </div>
        </div>
      </div>

      {!infoRequest && (
        <div className={`mb-3 rounded-xl border px-3 py-2 text-xs leading-5 ${styles.box}`}>
          {risk?.reason || "Revise a acao antes de permitir."}
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-sm leading-6 text-zinc-200">
        <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-zinc-600">Solicitacao</div>
        <div className="max-h-28 overflow-auto whitespace-pre-wrap break-words">{request.question}</div>
      </div>

      {command && !infoRequest && (
        <div className="mt-3 rounded-xl border border-white/10 bg-black/35 p-3">
          <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-zinc-600">Comando real</div>
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-zinc-300">{command}</pre>
        </div>
      )}

      {infoRequest && (
        <textarea
          value={customReply}
          onChange={(event) => setCustomReply(event.target.value)}
          rows={3}
          placeholder="Resposta para o OpenClaude"
          className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
        />
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => onReply(request.requestId, "n")}>
          <X size={15} /> Negar
        </Button>
        {canRemember && (
          <Button variant="secondary" onClick={() => onReply(request.requestId, "always:n")}>
            <Save size={15} /> Sempre negar
          </Button>
        )}
        {infoRequest ? (
          <Button disabled={!customReply.trim()} onClick={() => onReply(request.requestId, customReply.trim())}>
            <Check size={15} /> Enviar
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => onReply(request.requestId, "y")}>
              <Check size={15} /> Permitir
            </Button>
            {canRemember && (
              <Button onClick={() => onReply(request.requestId, "always:y")}>
                <Save size={15} /> Lembrar
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ApprovalQueue({ requests, onReply }: ApprovalQueueProps) {
  if (requests.length === 0) return null;

  return (
    <aside className="fixed bottom-5 right-5 z-50 w-[min(520px,calc(100vw-40px))] rounded-3xl border border-orange-400/25 bg-[#0b1019]/95 p-4 shadow-2xl backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-zinc-100">Fila de aprovacoes</div>
          <div className="text-xs text-zinc-500">{requests.length} pendente(s)</div>
        </div>
        <span className="rounded-full border border-orange-400/25 bg-orange-400/10 px-2.5 py-1 text-xs text-orange-100">OpenClaude</span>
      </div>
      <div className="max-h-[70vh] space-y-3 overflow-auto pr-1">
        {requests.map((request) => (
          <PermissionCard key={request.requestId} request={request} onReply={onReply} />
        ))}
      </div>
    </aside>
  );
}
