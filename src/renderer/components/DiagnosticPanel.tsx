import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Cpu,
  Gauge,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  TerminalSquare,
  Wrench,
  XCircle
} from "lucide-react";

type DiagnosticStatus = "ok" | "warning" | "error" | "info";

type DiagnosticCheck = {
  id: string;
  title: string;
  status: DiagnosticStatus;
  value?: string;
  details?: string;
};

type DiagnosticPortProcess = {
  protocol?: string;
  address?: string;
  port: number;
  state?: string;
  pid?: string;
  raw: string;
};

type EnvironmentDiagnosticReport = {
  ok: boolean;
  generatedAt: string;
  platform: string;
  hostname: string;
  target: string;
  port: number;
  summary: DiagnosticCheck[];
  tools: DiagnosticCheck[];
  openClaude: DiagnosticCheck[];
  grpc: DiagnosticCheck[];
  provider: DiagnosticCheck[];
  orchestrator: DiagnosticCheck[];
  env: Record<string, string>;
  portProcesses: DiagnosticPortProcess[];
  recommendations: string[];
};

function statusText(status: DiagnosticStatus) {
  if (status === "ok") return "OK";
  if (status === "warning") return "Aviso";
  if (status === "error") return "Erro";
  return "Info";
}

function statusClass(status: DiagnosticStatus) {
  if (status === "ok") return "border-emerald-400/20 bg-emerald-500/10 text-emerald-200";
  if (status === "warning") return "border-yellow-400/25 bg-yellow-500/10 text-yellow-100";
  if (status === "error") return "border-red-400/25 bg-red-500/10 text-red-200";
  return "border-blue-400/20 bg-blue-500/10 text-blue-200";
}

function statusIcon(status: DiagnosticStatus) {
  if (status === "ok") return <CheckCircle2 size={15} />;
  if (status === "warning") return <AlertTriangle size={15} />;
  if (status === "error") return <XCircle size={15} />;
  return <Activity size={15} />;
}

function formatDate(value?: string) {
  if (!value) return "";
  try {
    return new Date(value).toLocaleString("pt-BR");
  } catch {
    return value;
  }
}

function CheckCard({ check }: { check: DiagnosticCheck }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-zinc-100">{check.title}</div>
          {check.value && <div className="mt-1 truncate text-xs text-zinc-400">{check.value}</div>}
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] ${statusClass(check.status)}`}>
          {statusIcon(check.status)} {statusText(check.status)}
        </span>
      </div>
      {check.details && (
        <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-black/20 p-2 text-[11px] leading-5 text-zinc-500">
          {check.details}
        </pre>
      )}
    </div>
  );
}

function Section({
  title,
  description,
  icon,
  children
}: {
  title: string;
  description?: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
          {icon}
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
          {description && <p className="mt-1 text-xs leading-5 text-zinc-500">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function checksGrid(checks: DiagnosticCheck[]) {
  return <div className="grid gap-3 xl:grid-cols-2">{checks.map((check) => <CheckCard key={check.id} check={check} />)}</div>;
}

function reportToText(report: EnvironmentDiagnosticReport) {
  const lines: string[] = [];
  lines.push("Zeta AI Desktop - Diagnostico do ambiente");
  lines.push(`Gerado em: ${formatDate(report.generatedAt)}`);
  lines.push(`Host: ${report.hostname}`);
  lines.push(`Plataforma: ${report.platform}`);
  lines.push(`gRPC: ${report.target}`);
  lines.push("");

  const addChecks = (title: string, checks: DiagnosticCheck[]) => {
    lines.push(`## ${title}`);
    for (const check of checks) {
      lines.push(`- [${statusText(check.status)}] ${check.title}: ${check.value || ""}`);
      if (check.details) lines.push(`  ${check.details.replace(/\n/g, "\n  ")}`);
    }
    lines.push("");
  };

  addChecks("Resumo", report.summary);
  addChecks("Ferramentas", report.tools);
  addChecks("OpenClaude", report.openClaude);
  addChecks("gRPC", report.grpc);
  addChecks("Provider", report.provider);
  addChecks("Orquestrador", report.orchestrator || []);

  lines.push("## Env efetivo mascarado");
  for (const [key, value] of Object.entries(report.env)) {
    lines.push(`- ${key}=${value}`);
  }
  lines.push("");

  lines.push("## Recomendacoes");
  if (report.recommendations.length === 0) lines.push("- Nenhuma recomendacao critica.");
  else report.recommendations.forEach((item) => lines.push(`- ${item}`));

  return lines.join("\n");
}

export function DiagnosticPanel() {
  const [report, setReport] = useState<EnvironmentDiagnosticReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [fixingLocks, setFixingLocks] = useState(false);
  const [lastAction, setLastAction] = useState("");

  const overallStatus = useMemo(() => report?.summary?.[0]?.status || "info", [report]);

  async function runDiagnostics() {
    if (!window.ocDesktop) return;
    setLoading(true);
    setLastAction("");
    try {
      const result = await window.ocDesktop.diagnosticarAmbiente();
      setReport(result);
    } finally {
      setLoading(false);
    }
  }

  async function killPort() {
    if (!window.ocDesktop) return;
    const confirmed = window.confirm("Finalizar processos detectados na porta gRPC?\n\nUse isso apenas quando o OpenClaude ficou preso em segundo plano.");
    if (!confirmed) return;

    setFixing(true);
    try {
      const result = await window.ocDesktop.corrigirPortaGrpc();
      setLastAction(result.message);
      await runDiagnostics();
    } finally {
      setFixing(false);
    }
  }

  async function clearStaleLocks() {
    if (!window.ocDesktop) return;
    const confirmed = window.confirm("Limpar locks travados do orquestrador?\n\nUse apenas quando nao houver uma execucao real usando esses arquivos.");
    if (!confirmed) return;

    setFixingLocks(true);
    try {
      const result = await window.ocDesktop.limparLocksTravadosOrquestrador();
      setLastAction(result.message);
      await runDiagnostics();
    } finally {
      setFixingLocks(false);
    }
  }

  async function copyReport() {
    if (!report) return;
    await navigator.clipboard.writeText(reportToText(report));
    setLastAction("Diagnostico copiado para a area de transferencia.");
  }

  useEffect(() => {
    void runDiagnostics();
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-auto p-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-3xl border border-white/10 bg-[#15171c]/75 p-5 shadow-soft backdrop-blur-xl">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-orange-400/20 bg-orange-400/10 text-orange-300">
                <Gauge size={21} />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-zinc-100">Diagnostico do ambiente</h1>
                <p className="mt-1 text-sm text-zinc-500">Verifique OpenClaude local, gRPC, porta, ferramentas e provider ativo.</p>
              </div>
            </div>

            {report && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <span>Gerado em {formatDate(report.generatedAt)}</span>
                <span>-</span>
                <span>{report.hostname}</span>
                <span>-</span>
                <span>{report.target}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs ${statusClass(overallStatus)}`}>
              {statusIcon(overallStatus)} {report?.summary?.[0]?.value || "aguardando"}
            </span>
            <button
              type="button"
              onClick={runDiagnostics}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-zinc-200 hover:bg-white/[0.06] disabled:opacity-60"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
              Verificar ambiente
            </button>
            <button
              type="button"
              onClick={copyReport}
              disabled={!report}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50"
            >
              <Clipboard size={15} />
              Copiar diagnostico
            </button>
          </div>
        </div>

        {lastAction && (
          <div className="rounded-2xl border border-orange-400/20 bg-orange-400/10 px-4 py-3 text-sm text-orange-100">
            {lastAction}
          </div>
        )}

        {!report ? (
          <div className="rounded-3xl border border-white/10 bg-[#15171c]/75 p-8 text-sm text-zinc-500">
            {loading ? "Verificando ambiente..." : "Nenhum diagnostico carregado."}
          </div>
        ) : (
          <>
            <Section title="Resumo" description="Visao geral dos pontos que podem impedir o uso normal do Zeta AI Desktop." icon={<ShieldAlert size={20} />}>
              {checksGrid(report.summary)}
            </Section>

            <Section title="Ferramentas locais" description="Dependencias usadas pelo OpenClaude e pela GUI para executar, compilar e mostrar diffs." icon={<TerminalSquare size={20} />}>
              {checksGrid(report.tools)}
            </Section>

            <Section title="OpenClaude" description="Confirma se a GUI esta apontando para a pasta local correta e se nao ha versao global interferindo." icon={<HardDrive size={20} />}>
              {checksGrid(report.openClaude)}
            </Section>

            <Section title="gRPC e porta" description="Estado da porta usada para comunicacao entre a GUI e o servidor OpenClaude." icon={<Server size={20} />}>
              <div className="space-y-3">
                {checksGrid(report.grpc)}

                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-zinc-100">Processos na porta {report.port}</div>
                      <div className="mt-1 text-xs text-zinc-500">
                        Use a correcao apenas se o OpenClaude ficou preso em segundo plano.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={killPort}
                      disabled={fixing || report.portProcesses.length === 0}
                      className="inline-flex items-center gap-2 rounded-xl border border-red-400/20 px-3 py-2 text-xs text-red-200 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      <Wrench size={14} />
                      Corrigir porta
                    </button>
                  </div>

                  {report.portProcesses.length === 0 ? (
                    <div className="text-xs text-zinc-500">Nenhum processo listado.</div>
                  ) : (
                    <div className="space-y-2">
                      {report.portProcesses.map((item, index) => (
                        <pre key={`${item.pid || index}-${item.raw}`} className="overflow-auto rounded-xl border border-white/[0.06] bg-black/25 p-2 text-[11px] text-zinc-500">
                          {item.raw}
                        </pre>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Section>

            <Section title="Provider e modelo" description="Configuracao efetiva usada pela GUI ao iniciar o OpenClaude." icon={<Cpu size={20} />}>
              {checksGrid(report.provider)}
            </Section>

            <Section title="Orquestrador" description="Banco local e estado base para tarefas multiagente." icon={<HardDrive size={20} />}>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div>
                    <div className="text-sm font-semibold text-zinc-100">Locks travados</div>
                    <div className="mt-1 text-xs text-zinc-500">
                      Libera locks expirados, antigos ou ligados a tarefas que nao estao mais ativas.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearStaleLocks}
                    disabled={fixingLocks}
                    className="inline-flex items-center gap-2 rounded-xl border border-yellow-400/20 px-3 py-2 text-xs text-yellow-100 hover:bg-yellow-500/10 disabled:opacity-50"
                  >
                    <Wrench size={14} />
                    Limpar locks travados
                  </button>
                </div>
                {checksGrid(report.orchestrator || [])}
              </div>
            </Section>

            <Section title="Variaveis efetivas" description="Snapshot mascarado das variaveis relevantes. Chaves e tokens nunca sao exibidos completos." icon={<Activity size={20} />}>
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <div className="grid gap-2 md:grid-cols-2">
                  {Object.entries(report.env).map(([key, value]) => (
                    <div key={key} className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                      <div className="truncate text-[11px] uppercase tracking-[0.16em] text-zinc-600">{key}</div>
                      <div className="mt-1 truncate font-mono text-xs text-zinc-300">{value || "-"}</div>
                    </div>
                  ))}
                </div>
              </div>
            </Section>

            <Section title="Recomendacoes" description="Acoes sugeridas para estabilizar o ambiente local." icon={<AlertTriangle size={20} />}>
              {report.recommendations.length === 0 ? (
                <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-sm text-emerald-200">
                  Nenhuma recomendacao critica detectada.
                </div>
              ) : (
                <div className="space-y-2">
                  {report.recommendations.map((item, index) => (
                    <div key={`${item}-${index}`} className="rounded-2xl border border-yellow-400/20 bg-yellow-500/10 p-3 text-sm leading-6 text-yellow-100">
                      {item}
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
