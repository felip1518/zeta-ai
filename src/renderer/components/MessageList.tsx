import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Copy,
  FileCode,
  LoaderCircle,
  ShieldAlert,
  TerminalSquare,
  UserRound,
  XCircle
} from "lucide-react";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt?: string;
};

export type ToolEvent = {
  id: string;
  sessionId?: string;
  kind: "tool_start" | "tool_result" | "permission" | "info" | string;
  toolName: string;
  status: "running" | "success" | "error" | "permission" | string;
  title: string;
  summary?: string;
  details?: string;
  createdAt: string;
  completedAt?: string;
};

export type WorkingState = {
  startedAt: string;
  label?: string;
};

function formatTime(value?: string) {
  if (!value) return "";
  try {
    return new Date(value).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "";
  }
}

function formatDurationMs(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function toolIcon(event: ToolEvent) {
  if (event.status === "error") return <XCircle size={15} />;
  if (event.status === "success") return <CheckCircle2 size={15} />;
  if (event.status === "permission") return <ShieldAlert size={15} />;
  return <Clock3 size={15} />;
}

function sanitizeToolEvents(events: ToolEvent[]) {
  return events.filter((event) => {
    const text = `${event.title || ""} ${event.summary || ""}`.toLowerCase();
    return !text.includes("resposta concluida") && !text.includes("resposta conclu") && !text.includes("tempo total:");
  });
}

function durationFromEvents(events: ToolEvent[], working?: WorkingState | null) {
  const starts = events.map((event) => new Date(event.createdAt).getTime()).filter(Number.isFinite);
  const ends = events
    .map((event) => new Date(event.completedAt || event.createdAt).getTime())
    .filter(Number.isFinite);

  if (working) {
    starts.push(new Date(working.startedAt).getTime());
    ends.push(Date.now());
  }

  if (!starts.length || !ends.length) return "00:00";
  return formatDurationMs(Math.max(...ends) - Math.min(...starts));
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      type="button"
      title={copied ? "Copiado" : "Copiar mensagem"}
      onClick={handleCopy}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
        copied ? "bg-emerald-400/10 text-emerald-300" : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
      }`}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function CodeBlock({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode }) {
  const language = /language-(\w+)/.exec(className || "")?.[1];
  const isBlock = Boolean(language || (className && className.includes("hljs")));
  const [copied, setCopied] = useState(false);

  const codeText = typeof children === "string" ? children : "";
  const lines = codeText.split("\n");
  const isDiff = language === "diff";
  const lineCount = lines.length;
  const maxLineDigits = String(lineCount).length;

  async function handleCopy() {
    try { await navigator.clipboard.writeText(codeText); } catch {
      const el = document.createElement("textarea");
      el.value = codeText;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  if (!isBlock) {
    return (
      <code className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[0.82em] text-orange-200" {...props}>
        {children}
      </code>
    );
  }

  return (
    <div className="group/code my-4 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a0d14]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] bg-white/[0.02] px-4 py-2">
        <div className="flex items-center gap-2">
          <FileCode size={13} className="text-zinc-500" />
          <span className="font-mono text-[11px] font-medium text-zinc-400">{language || "code"}</span>
          <span className="text-[10px] text-zinc-600">{lineCount} linha{lineCount !== 1 ? "s" : ""}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] transition ${
            copied ? "bg-emerald-400/10 text-emerald-300" : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-300"
          }`}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "Copiado" : "Copiar"}</span>
        </button>
      </div>

      {/* Code */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-[0.8em] leading-[1.7]">
          <tbody className="divide-y divide-white/[0.03]">
            {lines.map((line, index) => {
              const lineNum = index + 1;
              const isAdded = isDiff && line.startsWith("+") && !line.startsWith("+++");
              const isRemoved = isDiff && line.startsWith("-") && !line.startsWith("---");
              const isMeta = isDiff && (line.startsWith("@@") || line.startsWith("diff ") || line.startsWith("index ") || line.startsWith("---") || line.startsWith("+++"));

              return (
                <tr
                  key={index}
                  className={`${
                    isAdded ? "bg-emerald-400/[0.06]" :
                    isRemoved ? "bg-red-400/[0.06]" :
                    isMeta ? "bg-white/[0.02]" : ""
                  }`}
                >
                  <td className="sticky left-0 select-none border-r border-white/[0.04] bg-inherit px-3 py-0 text-right text-[0.85em] text-zinc-600" style={{ minWidth: `${maxLineDigits * 1.2 + 1.5}em` }}>
                    {lineNum}
                  </td>
                  <td className={`px-4 py-0 whitespace-pre-wrap break-all ${
                    isAdded ? "text-emerald-300" :
                    isRemoved ? "text-red-300" :
                    isMeta ? "text-amber-300/70" :
                    "text-zinc-300"
                  }`}>
                    {line}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ToolActivitySummary({
  events,
  working,
  streamingText
}: {
  events: ToolEvent[];
  working?: WorkingState | null;
  streamingText?: string;
}) {
  const [, setNow] = useState(Date.now());

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [working]);

  const visible = sanitizeToolEvents(events);
  const duration = durationFromEvents(visible, working ?? null);
  const hasErrors = visible.some((event) => event.status === "error");
  const runningCount = visible.filter((event) => event.status === "running").length;
  const doneCount = visible.filter((event) => event.status === "success").length;

  return (
    <div className="space-y-3">
      {/* Working indicator */}
      {working && (
        <div className="flex items-center gap-3 rounded-2xl border border-orange-400/15 bg-orange-400/[0.06] px-4 py-3">
          <LoaderCircle size={16} className="shrink-0 animate-spin text-orange-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-orange-200">
              {runningCount > 0 ? "Executando ferramentas" : streamingText ? "Gerando resposta" : "Analisando"}
            </div>
            <div className="text-xs text-zinc-500">
              {working.label ?? "Processando..."} · {duration}
            </div>
          </div>
          {doneCount > 0 && (
            <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-zinc-400">
              {doneCount} / {visible.length || "?"}
            </span>
          )}
        </div>
      )}

      {/* Streaming text preview */}
      {streamingText && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0f1117] px-5 py-4">
          <div className="mb-2 flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-400" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-orange-300/80">Pensando</span>
            </div>
          </div>
          <div className="prose prose-invert max-w-none text-sm leading-7 text-zinc-300">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{
                code: CodeBlock as React.ComponentType<React.HTMLAttributes<HTMLElement>>,
                table: ({ children }) => (
                  <div className="my-3 overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-xs">{children}</table>
                  </div>
                ),
                th: ({ children }) => (
                  <th className="border-b border-white/10 bg-white/[0.04] px-4 py-2 text-left font-medium text-zinc-300">{children}</th>
                ),
                td: ({ children }) => (
                  <td className="border-b border-white/[0.06] px-4 py-2 text-zinc-400">{children}</td>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="my-2 border-l-2 border-orange-400/40 pl-4 text-zinc-400 italic">{children}</blockquote>
                )
              }}
            >
              {streamingText}
            </ReactMarkdown>
          </div>
          <span className="mt-1 inline-block h-4 w-0.5 animate-pulse bg-orange-400 align-middle" />
        </div>
      )}

      {/* Tool events */}
      {visible.length > 0 && (
        <details className="group rounded-2xl border border-white/[0.06] bg-white/[0.01]">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 select-none">
            <TerminalSquare size={14} className="shrink-0 text-zinc-500" />
            <span className="text-xs text-zinc-500">Atividade do agente</span>
            {hasErrors && <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] text-red-200">erro</span>}
            <ChevronRight size={12} className="ml-auto text-zinc-600 transition group-open:rotate-90" />
          </summary>
          <div className="space-y-1 border-t border-white/[0.05] px-4 py-2">
            {visible.map((event) => (
              <div key={event.id} className="flex items-start gap-3 rounded-lg px-2 py-1.5">
                <span className={`mt-0.5 shrink-0 ${
                  event.status === "error" ? "text-red-400" :
                  event.status === "success" ? "text-emerald-400" :
                  event.status === "permission" ? "text-yellow-400" :
                  "text-orange-400"
                }`}>
                  {toolIcon(event)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-zinc-300">{event.title || event.toolName}</span>
                    <span className="text-[11px] text-zinc-600">{formatTime(event.createdAt)}</span>
                  </div>
                  {event.summary && (
                    <div className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[11px] leading-5 text-zinc-500">
                      {event.summary.slice(0, 300)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function MessageList({
  messages,
  toolEvents = [],
  sessionTitle,
  summary,
  working,
  streamingText
}: {
  messages: ChatMessage[];
  toolEvents?: ToolEvent[];
  sessionTitle?: string;
  summary?: string;
  working?: WorkingState | null;
  streamingText?: string;
}) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const visibleToolEvents = useMemo(() => sanitizeToolEvents(toolEvents), [toolEvents]);

  const isNearBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }, []);

  const lastMsgCount = useRef(0);
  useEffect(() => {
    const countChanged = messages.length !== lastMsgCount.current;
    lastMsgCount.current = messages.length;
    if ((countChanged || working?.startedAt) && isNearBottom()) {
      const timer = window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [messages.length, working?.startedAt, isNearBottom]);

  const scrollDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!working || !isNearBottom()) return;
    if (scrollDebounce.current) clearTimeout(scrollDebounce.current);
    scrollDebounce.current = setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 80);
    return () => {
      if (scrollDebounce.current) clearTimeout(scrollDebounce.current);
    };
  }, [messages[messages.length - 1]?.content, working, isNearBottom]);

  if (messages.length === 0 && !visibleToolEvents.length && !working && !streamingText) {
    return null;
  }

  return (
    <div ref={containerRef} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-6 py-6 pb-10">
        {(sessionTitle || summary) && (
          <div className="mb-1 rounded-2xl border border-white/[0.05] bg-white/[0.02] p-4 text-xs leading-5 text-zinc-500">
            <div className="mb-1 text-sm font-medium text-zinc-300">{sessionTitle ?? "Sessao atual"}</div>
            {summary ? (
              <div className="line-clamp-3 whitespace-pre-wrap">{summary}</div>
            ) : (
              <div>Resumo sera gerado automaticamente conforme a conversa avancar.</div>
            )}
          </div>
        )}

        {messages.map((message) => {
          const isUser = message.role === "user";
          const isError = message.role === "system";
          const bubbleClass = isUser
            ? "border border-white/[0.08] bg-white/[0.04] text-zinc-200"
            : isError
              ? "border border-red-400/20 bg-red-500/[0.08] text-red-50"
              : "border border-white/[0.05] bg-[#0f1117] text-zinc-200";

          return (
            <div key={message.id} className={`flex gap-4 ${isUser ? "justify-end" : "justify-start"}`}>
              {!isUser && (
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                    isError
                      ? "border-red-400/20 bg-red-500/[0.10] text-red-300"
                      : "border-white/[0.06] bg-white/[0.03] text-zinc-400"
                  }`}
                >
                  {isError ? <AlertTriangle size={15} /> : <Bot size={15} />}
                </div>
              )}

              <div className="group flex min-w-0 max-w-[82%] flex-col">
                <div className={`rounded-2xl px-5 py-3.5 text-sm leading-7 ${bubbleClass}`}>
                  <div className="prose prose-invert max-w-none prose-p:my-1 prose-pre:my-0 prose-pre:bg-transparent prose-pre:p-0 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-headings:text-zinc-100 prose-a:text-orange-300">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      rehypePlugins={[rehypeHighlight]}
                      components={{
                        code: CodeBlock as React.ComponentType<React.HTMLAttributes<HTMLElement>>,
                        table: ({ children }) => (
                          <div className="my-3 overflow-x-auto rounded-xl border border-white/[0.06]">
                            <table className="w-full text-xs">{children}</table>
                          </div>
                        ),
                        th: ({ children }) => (
                          <th className="border-b border-white/[0.06] bg-white/[0.02] px-4 py-2 text-left font-medium text-zinc-300">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="border-b border-white/[0.04] px-4 py-2 text-zinc-400">
                            {children}
                          </td>
                        ),
                        blockquote: ({ children }) => (
                          <blockquote className="my-2 border-l-2 border-orange-400/40 pl-4 text-zinc-400 italic">
                            {children}
                          </blockquote>
                        )
                      }}
                    >
                      {message.content}
                    </ReactMarkdown>
                  </div>
                </div>

                <div className={`mt-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-100 ${isUser ? "justify-end pr-2" : "justify-start pl-2"}`}>
                  {message.createdAt && <span className="text-[11px] text-zinc-600">{formatTime(message.createdAt)}</span>}
                  <CopyButton text={message.content} />
                </div>
              </div>

              {isUser && (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.03] text-zinc-400">
                  <UserRound size={15} />
                </div>
              )}
            </div>
          );
        })}

        {(visibleToolEvents.length > 0 || working || streamingText) && (
          <ToolActivitySummary events={visibleToolEvents} working={working} streamingText={streamingText} />
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}
