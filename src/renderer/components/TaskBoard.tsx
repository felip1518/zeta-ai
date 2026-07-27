import { AlertTriangle, CheckCircle2, Clock3, FileCode2, Loader2, PauseCircle, Play, PlayCircle, RefreshCw, ShieldAlert } from "lucide-react";
import { useState } from "react";

type OrchestratorTaskStatus = "draft" | "queued" | "running" | "waiting_permission" | "blocked" | "failed" | "completed" | "reviewing" | "cancelled";
type OrchestratorPriority = "low" | "medium" | "high" | "critical";

type TaskBoardTask = {
  id: string;
  title: string;
  objective: string;
  role: string;
  taskType: string;
  provider?: string;
  model?: string;
  status: OrchestratorTaskStatus;
  priority: OrchestratorPriority;
  allowedFiles: string[];
  failedAttempts: number;
};

type TaskBoardProps = {
  tasks: TaskBoardTask[];
  selectedTaskId?: string;
  onSelectTask: (taskId: string) => void;
  onExecuteTask?: (taskId: string) => void;
  onUpdateTaskModel?: (taskId: string, provider: string, model: string) => void;
  executingTaskId?: string;
};

type BoardColumn = {
  status: OrchestratorTaskStatus;
  title: string;
  icon: JSX.Element;
  extraStatuses?: OrchestratorTaskStatus[];
};

const BOARD_COLUMNS: BoardColumn[] = [
  { status: "draft", title: "Rascunho", icon: <Clock3 size={15} /> },
  { status: "queued", title: "Na fila", icon: <PauseCircle size={15} /> },
  { status: "running", title: "Executando", icon: <Loader2 size={15} /> },
  { status: "waiting_permission", title: "Aguardando permissao", icon: <ShieldAlert size={15} /> },
  { status: "blocked", title: "Bloqueada", icon: <AlertTriangle size={15} />, extraStatuses: ["cancelled"] },
  { status: "failed", title: "Falhou", icon: <AlertTriangle size={15} /> },
  { status: "completed", title: "Concluida", icon: <CheckCircle2 size={15} /> },
  { status: "reviewing", title: "Em revisao", icon: <PlayCircle size={15} /> }
];

function statusClass(status: string) {
  if (status === "completed") return "border-emerald-400/20 bg-emerald-500/10 text-emerald-200";
  if (status === "failed" || status === "blocked" || status === "cancelled") return "border-red-400/25 bg-red-500/10 text-red-200";
  if (status === "running" || status === "queued" || status === "waiting_permission") return "border-orange-400/25 bg-orange-500/10 text-orange-100";
  return "border-white/10 bg-white/[0.04] text-zinc-300";
}
function priorityLabel(priority: OrchestratorPriority) {
  if (priority === "critical") return "Critica";
  if (priority === "high") return "Alta";
  if (priority === "low") return "Baixa";
  return "Media";
}

function priorityClass(priority: OrchestratorPriority) {
  if (priority === "critical") return "border-red-400/25 bg-red-500/10 text-red-200";
  if (priority === "high") return "border-orange-400/25 bg-orange-500/10 text-orange-100";
  if (priority === "low") return "border-blue-400/20 bg-blue-500/10 text-blue-200";
  return "border-white/10 bg-white/[0.04] text-zinc-300";
}

function statusLabel(status: OrchestratorTaskStatus | string) {
  const labels: Record<string, string> = {
    draft: "Rascunho",
    queued: "Na fila",
    running: "Executando",
    waiting_permission: "Permissao",
    blocked: "Bloqueada",
    failed: "Falhou",
    completed: "Concluida",
    reviewing: "Revisao",
    cancelled: "Cancelada"
  };
  return labels[status] || status;
}

function columnTasks(tasks: TaskBoardTask[], column: BoardColumn) {
  const accepted = new Set<OrchestratorTaskStatus>([column.status, ...(column.extraStatuses || [])]);
  return tasks.filter((task) => accepted.has(task.status));
}

function TaskCard({
  task,
  active,
  onSelectTask,
  onExecuteTask,
  onUpdateTaskModel,
  isExecuting
}: {
  task: TaskBoardTask;
  active: boolean;
  onSelectTask: (taskId: string) => void;
  onExecuteTask?: (taskId: string) => void;
  onUpdateTaskModel?: (taskId: string, provider: string, model: string) => void;
  isExecuting?: boolean;
}) {
  const allowedPreview = task.allowedFiles.slice(0, 2);
  const [editing, setEditing] = useState(false);
  const [editProvider, setEditProvider] = useState(task.provider || "");
  const [editModel, setEditModel] = useState(task.model || "");
  const canExecute = task.status === "failed" || task.status === "draft" || task.status === "blocked" || task.status === "cancelled";

  function startEdit() {
    setEditProvider(task.provider || "");
    setEditModel(task.model || "");
    setEditing(true);
  }

  function saveEdit() {
    onUpdateTaskModel?.(task.id, editProvider.trim(), editModel.trim());
    setEditing(false);
  }

  function cancelEdit() {
    setEditing(false);
  }

  return (
    <button
      type="button"
      onClick={() => onSelectTask(task.id)}
      className={`w-full rounded-2xl border p-4 text-left transition ${
        active ? "border-orange-400/35 bg-orange-400/10" : "border-white/10 bg-black/20 hover:bg-white/[0.04]"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words text-sm font-semibold leading-5 text-zinc-100">{task.title}</div>
          <div className="mt-1 truncate text-xs text-zinc-500">{task.role} / {task.taskType}</div>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] ${statusClass(task.status)}`}>
          {statusLabel(task.status)}
        </span>
      </div>

      <div className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-zinc-500">{task.objective}</div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className={`rounded-full border px-2 py-1 text-[10px] ${priorityClass(task.priority)}`}>{priorityLabel(task.priority)}</span>
        {task.provider && <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-zinc-400">{task.provider}</span>}
        {task.model && <span className="max-w-full break-all rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-zinc-400">{task.model}</span>}
      </div>

      {/* Edição inline de provider/model */}
      {editing && (
        <div className="mt-3 rounded-xl border border-orange-400/30 bg-black/30 p-3" onClick={(e) => e.stopPropagation()}>
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-orange-300">Editar modelo da tarefa</div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={editProvider}
              onChange={(e) => setEditProvider(e.target.value)}
              className="h-8 rounded-lg border border-white/10 bg-[#101216] px-2 text-xs text-zinc-100 outline-none"
              placeholder="provider"
            />
            <input
              value={editModel}
              onChange={(e) => setEditModel(e.target.value)}
              className="h-8 rounded-lg border border-white/10 bg-[#101216] px-2 text-xs text-zinc-100 outline-none"
              placeholder="modelo"
            />
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={saveEdit}
              className="rounded-lg bg-orange-500/20 px-3 py-1 text-[10px] font-medium text-orange-200 hover:bg-orange-500/30"
            >
              Salvar
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] text-zinc-400 hover:text-zinc-200"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 space-y-1">
        {allowedPreview.length === 0 ? (
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-600">
            <FileCode2 size={12} /> workspace inteiro
          </div>
        ) : (
          allowedPreview.map((file) => (
            <div key={file} className="flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-500">
              <FileCode2 size={12} className="shrink-0" />
              <span className="truncate">{file}</span>
            </div>
          ))
        )}
        {task.allowedFiles.length > allowedPreview.length && (
          <div className="text-[11px] text-zinc-600">+{task.allowedFiles.length - allowedPreview.length} arquivo(s)</div>
        )}
      </div>

      {task.failedAttempts > 0 && <div className="mt-2 text-[11px] text-red-200">Falhas: {task.failedAttempts}</div>}

      {/* Botões de ação */}
      <div className="mt-3 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
        {canExecute && onExecuteTask && (
          <button
            type="button"
            disabled={isExecuting}
            onClick={() => onExecuteTask(task.id)}
            className="flex items-center gap-1 rounded-lg border border-orange-400/25 bg-orange-500/10 px-2 py-1 text-[10px] text-orange-200 transition hover:bg-orange-500/20 disabled:opacity-40"
          >
            {isExecuting ? <RefreshCw size={11} className="animate-spin" /> : <Play size={11} />}
            {isExecuting ? "Executando..." : "Executar"}
          </button>
        )}
        {onUpdateTaskModel && (
          <button
            type="button"
            onClick={startEdit}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-zinc-400 transition hover:border-white/20 hover:text-zinc-200"
          >
            ✏️ Editar
          </button>
        )}
      </div>
    </button>
  );
}

export function TaskBoard({ tasks, selectedTaskId, onSelectTask, onExecuteTask, onUpdateTaskModel, executingTaskId }: TaskBoardProps) {
  return (
    <div className="space-y-3">
      {BOARD_COLUMNS.map((column) => {
        const items = columnTasks(tasks, column);
        return (
          <section key={column.status} className="rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-zinc-300">
                <span className="shrink-0 text-zinc-500">{column.icon}</span>
                <span className="truncate">{column.title}</span>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-500">{items.length}</span>
            </div>

            {items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-zinc-600">Vazio</div>
            ) : (
              <div className="space-y-2">
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    active={task.id === selectedTaskId}
                    onSelectTask={onSelectTask}
                    onExecuteTask={onExecuteTask}
                    onUpdateTaskModel={onUpdateTaskModel}
                    isExecuting={executingTaskId === task.id}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
