import { useState } from "react";
import { AlertTriangle, Check, Info, Save, ShieldAlert, ShieldCheck, X } from "lucide-react";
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
};

function riskStyles(level?: string) {
  if (level === "alto") {
    return {
      icon: <ShieldAlert size={22} />,
      label: "Risco alto",
      box: "border-red-400/30 bg-red-500/10 text-red-200",
      badge: "border-red-400/30 bg-red-500/10 text-red-200"
    };
  }
  if (level === "medio") {
    return {
      icon: <AlertTriangle size={22} />,
      label: "Risco médio",
      box: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100",
      badge: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100"
    };
  }
  return {
    icon: <ShieldCheck size={22} />,
    label: "Risco baixo",
    box: "border-emerald-400/25 bg-emerald-500/10 text-emerald-100",
    badge: "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
  };
}

export function PermissionModal({
  request,
  onReply
}: {
  request: PendingPermission | null;
  onReply: (reply: string) => void;
}) {
  const [customReply, setCustomReply] = useState("");

  if (!request) return null;

  const isInfoRequest = Number(request.type) === 1 || String(request.type) === "REQUEST_INFORMATION";
  const risk = request.risk;
  const styles = riskStyles(risk?.level);
  const command = request.command || risk?.command;
  const canRemember = Boolean(request.canRemember ?? risk?.canRemember);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-3xl border border-orange-400/30 bg-[#0b1019] p-6 shadow-2xl">
        <div className="mb-5 flex items-start gap-4">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${styles.badge}`}>
            {isInfoRequest ? <Info size={22} /> : styles.icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-zinc-100">Permissão solicitada pelo OpenClaude</h2>
              {!isInfoRequest && <span className={`rounded-full border px-2.5 py-1 text-xs ${styles.badge}`}>{risk?.title || styles.label}</span>}
            </div>
            <p className="mt-1 text-sm text-zinc-400">
              Revise antes de permitir. A resposta será enviada de volta ao fluxo gRPC do OpenClaude.
            </p>
          </div>
        </div>

        {!isInfoRequest && (
          <div className={`mb-4 rounded-2xl border p-4 text-sm leading-6 ${styles.box}`}>
            <div className="font-medium">{risk?.title || styles.label}</div>
            <div className="mt-1 opacity-90">{risk?.reason || "Revise a ação antes de permitir."}</div>
          </div>
        )}

        <div className="rounded-2xl border border-white/10 bg-black/25 p-4 text-sm leading-7 text-zinc-200">
          <div className="mb-2 text-xs uppercase tracking-[0.24em] text-zinc-600">Solicitação</div>
          <div className="whitespace-pre-wrap break-words">{request.question}</div>
        </div>

        {command && !isInfoRequest && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-black/35 p-4">
            <div className="mb-2 text-xs uppercase tracking-[0.24em] text-zinc-600">Comando / ação detectada</div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-5 text-zinc-300">{command}</pre>
          </div>
        )}

        {isInfoRequest && (
          <textarea
            value={customReply}
            onChange={(event) => setCustomReply(event.target.value)}
            rows={4}
            placeholder="Digite a resposta para o OpenClaude..."
            className="mt-4 w-full resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-zinc-100 outline-none focus:border-orange-400/40"
          />
        )}

        <div className="mt-6 flex flex-wrap justify-between gap-3">
          <div className="max-w-sm text-xs leading-5 text-zinc-500">
            {canRemember ? "Você pode salvar esta decisão para este projeto." : "Esta ação não pode ser salva como regra por segurança."}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={() => onReply("n")}>
              <X size={16} /> Negar
            </Button>
            {canRemember && !isInfoRequest && (
              <Button variant="secondary" onClick={() => onReply("always:n")}>
                <Save size={16} /> Sempre negar
              </Button>
            )}
            {isInfoRequest ? (
              <Button disabled={!customReply.trim()} onClick={() => onReply(customReply.trim())}>
                <Check size={16} /> Enviar resposta
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => onReply("y")}>
                  <Check size={16} /> Permitir uma vez
                </Button>
                {canRemember && (
                  <Button onClick={() => onReply("always:y")}>
                    <Save size={16} /> Sempre permitir neste projeto
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
