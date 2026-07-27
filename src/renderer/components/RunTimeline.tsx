import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, FileText, MessageSquare, PlayCircle, ShieldQuestion, TerminalSquare, Wrench } from "lucide-react";

type OrchestratorTask = {
  id: string;
  title: string;
  taskType: string;
};

type OrchestratorRun = {
  id: string;
  taskId: string;
  provider: string;
  model: string;
  status: string;
  startedAt: string;
  finishedAt?: string;
  errorMessage?: string;
};

type RunMessage = {
  id: string;
  runId?: string;
  role: string;
  content: string;
  createdAt: string;
};

type RunToolEvent = {
  id: string;
  runId?: string;
  toolName: string;
  status: string;
  title: string;
  summary?: string;
  details?: string;
  createdAt: string;
  completedAt?: string;
  kind?: string;
};

type RunTimelineProps = {
  task?: OrchestratorTask | null;
  runs: OrchestratorRun[];
  messages: RunMessage[];
  toolEvents: RunToolEvent[];
};

type TimelineEvent = {
  id: string;
  at: string;
  kind: "model" | "prompt" | "tool" | "permission" | "error" | "test" | "done" | "message";
  title: string;
  meta: string;
  content?: string;
  status?: string;
};

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("pt-BR");
}

function statusClass(status?: string) {
  if (status === "completed" || status === "success") return "border-emerald-400/20 bg-emerald-500/10 text-emerald-200";
  if (status === "failed" || status === "error") return "border-red-400/25 bg-red-500/10 text-red-200";
  if (status === "running" || status === "permission") return "border-orange-400/25 bg-orange-500/10 text-orange-100";
  return "border-white/10 bg-white/[0.04] text-zinc-300";
}

function iconFor(kind: TimelineEvent["kind"]) {
  if (kind === "model") return <PlayCircle size={15} />;
  if (kind === "prompt") return <FileText size={15} />;
  if (kind === "tool") return <Wrench size={15} />;
  if (kind === "permission") return <ShieldQuestion size={15} />;
  if (kind === "error") return <AlertTriangle size={15} />;
  if (kind === "test") return <TerminalSquare size={15} />;
  if (kind === "done") return <CheckCircle2 size={15} />;
  return <MessageSquare size={15} />;
}

function maskSecrets(value: string) {
  return value
    .replace(/\b(sk-[A-Za-z0-9_-]{10,})\b/g, "sk-***")
    .replace(/\b(api[_-]?key|token|secret|authorization|bearer)\b\s*[:=]\s*["']?[^"'\s,}]+/gi, "$1=***");
}

function shortContent(value?: string, expanded?: boolean) {
  if (!value) return "";
  const clean = maskSecrets(value.trim());
  if (expanded || clean.length <= 420) return clean;
  return `${clean.slice(0, 420)}...`;
}

function runMessagesFor(messages: RunMessage[], run: OrchestratorRun, runIndex: number) {
  const withRunId = messages.filter((message) => message.runId === run.id);
  if (withRunId.length > 0) return withRunId;
  return runIndex === 0 ? messages.filter((message) => !message.runId) : [];
}

function runToolEventsFor(events: RunToolEvent[], run: OrchestratorRun, runIndex: number) {
  const withRunId = events.filter((event) => event.runId === run.id);
  if (withRunId.length > 0) return withRunId;
  return runIndex === 0 ? events.filter((event) => !event.runId) : [];
}

function messageTitle(role: string) {
  if (role === "user") return "Prompt enviado";
  if (role === "assistant") return "Conclusão";
  if (role === "tool") return "Mensagem de ferramenta";
  return "Mensagem";
}

function messageKind(role: string): TimelineEvent["kind"] {
  if (role === "user") return "prompt";
  if (role === "assistant") return "done";
  if (role === "tool") return "tool";
  return "message";
}

function toolKind(event: RunToolEvent): TimelineEvent["kind"] {
  if (event.kind === "permission" || event.status === "permission") return "permission";
  if (event.status === "error") return "error";
  return "tool";
}

function buildTimeline(task: OrchestratorTask | null | undefined, runs: OrchestratorRun[], messages: RunMessage[], toolEvents: RunToolEvent[]) {
  const events: TimelineEvent[] = [];
  const orderedRuns = [...runs].sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());

  orderedRuns.forEach((run, runIndex) => {
    events.push({
      id: `${run.id}:model`,
      at: run.startedAt,
      kind: task?.taskType === "qa" ? "test" : "model",
      title: task?.taskType === "qa" ? "Teste iniciado" : "Modelo usado",
      meta: `${run.provider} / ${run.model}`,
      status: run.status
    });

    for (const message of runMessagesFor(messages, run, runIndex)) {
      events.push({
        id: `${run.id}:message:${message.id}`,
        at: message.createdAt,
        kind: messageKind(message.role),
        title: messageTitle(message.role),
        meta: message.role,
        content: message.content
      });
    }

    for (const event of runToolEventsFor(toolEvents, run, runIndex)) {
      events.push({
        id: `${run.id}:tool:${event.id}`,
        at: event.createdAt,
        kind: toolKind(event),
        title: event.title || event.toolName,
        meta: `${event.toolName} / ${event.status}`,
        content: event.summary || event.details,
        status: event.status
      });
    }

    if (run.errorMessage) {
      events.push({
        id: `${run.id}:error`,
        at: run.finishedAt || run.startedAt,
        kind: "error",
        title: "Erro",
        meta: run.status,
        content: run.errorMessage,
        status: "error"
      });
    } else if (run.finishedAt || run.status === "completed") {
      events.push({
        id: `${run.id}:done`,
        at: run.finishedAt || run.startedAt,
        kind: "done",
        title: "Conclusão",
        meta: run.status,
        status: run.status
      });
    }
  });

  return events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

export function RunTimeline({ task, runs, messages, toolEvents }: RunTimelineProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const events = useMemo(() => buildTimeline(task, runs, messages, toolEvents), [task, runs, messages, toolEvents]);

  if (runs.length === 0) {
    return <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm text-zinc-500">Sem runs para esta tarefa.</div>;
  }

  if (events.length === 0) {
    return <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm text-zinc-500">Nenhum evento registrado.</div>;
  }

  return (
    <div className="space-y-3">
      {events.map((event, index) => {
        const content = shortContent(event.content, expanded[event.id]);
        const canExpand = Boolean(event.content && maskSecrets(event.content).trim().length > 420);

        return (
          <div key={event.id} className="relative pl-7">
            {index < events.length - 1 && <div className="absolute left-[9px] top-7 h-[calc(100%-16px)] w-px bg-white/10" />}
            <div className={`absolute left-0 top-1 flex h-5 w-5 items-center justify-center rounded-full border ${statusClass(event.status)}`}>
              {iconFor(event.kind)}
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-zinc-100">{event.title}</div>
                  <div className="mt-1 truncate text-xs text-zinc-500">{event.meta}</div>
                </div>
                <div className="shrink-0 text-[11px] text-zinc-600">{formatDate(event.at)}</div>
              </div>

              {content && (
                <pre className="mt-3 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-black/25 p-3 text-[11px] leading-5 text-zinc-400">
                  {content}
                </pre>
              )}

              {canExpand && (
                <button
                  type="button"
                  onClick={() => setExpanded((current) => ({ ...current, [event.id]: !current[event.id] }))}
                  className="mt-2 text-xs text-orange-200 hover:text-orange-100"
                >
                  {expanded[event.id] ? "Recolher" : "Expandir"}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
