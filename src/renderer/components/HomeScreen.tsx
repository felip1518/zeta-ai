import { useState } from "react";
import {
  Calendar,
  Code2,
  FolderGit2,
  Globe,
  Mail,
  MessageSquareText,
  Paperclip,
  Search,
  SendHorizonal,
  Zap
} from "lucide-react";
import type { ImportedChatFile } from "./Composer";
import type { SidebarSession } from "./Sidebar";

type HomeScreenProps = {
  workspaceName?: string;
  sessions: SidebarSession[];
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onSubmit: (text: string, files?: ImportedChatFile[]) => void;
  onSelectWorkspace: () => void;
};

const QUICK_CARDS = [
  {
    icon: Globe,
    title: "Analisar codebase",
    description: "Explore a estrutura do projeto e encontre padrões",
    prompt: "Analise a estrutura deste projeto e me explique a arquitetura."
  },
  {
    icon: Code2,
    title: "Nova feature",
    description: "Implemente uma funcionalidade do zero",
    prompt: "Crie uma nova funcionalidade de "
  },
  {
    icon: Search,
    title: "Encontrar e corrigir",
    description: "Localize bugs e sugira correções",
    prompt: "Analise o código em busca de bugs e problemas de performance."
  },
  {
    icon: FolderGit2,
    title: "Revisar alterações",
    description: "Revise as mudanças recentes no repositório",
    prompt: "Revise as alterações recentes no Git e me dê um resumo."
  }
];

const CONNECT_CARDS = [
  {
    icon: MessageSquareText,
    title: "Conectar mensagens",
    description: "Integre com Slack, Discord ou Telegram"
  },
  {
    icon: Mail,
    title: "Conectar email",
    description: "Vincule sua conta de email"
  },
  {
    icon: Calendar,
    title: "Conectar calendário",
    description: "Sincronize com Google Calendar"
  }
];

export function HomeScreen({
  workspaceName,
  sessions,
  onNewChat,
  onOpenChat,
  onSubmit,
  onSelectWorkspace
}: HomeScreenProps) {
  const [quickInput, setQuickInput] = useState("");

  function handleQuickSubmit() {
    const text = quickInput.trim();
    if (!text) return;
    setQuickInput("");
    onSubmit(text);
  }

  function handleCardClick(prompt: string) {
    onSubmit(prompt);
  }

  return (
    <div className="flex h-full flex-col items-center justify-center px-6">
      {/* Heading */}
      <div className="mb-10 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          {workspaceName
            ? `O que devemos construir em ${workspaceName}?`
            : "O que devemos construir hoje?"}
        </h1>
        <p className="mt-2 text-sm text-zinc-500">
          Descreva sua tarefa ou escolha um atalho abaixo.
        </p>
      </div>

      {/* Quick Action Cards */}
      <div className="mb-8 grid w-full max-w-2xl grid-cols-2 gap-3">
        {QUICK_CARDS.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={() => handleCardClick(card.prompt)}
            className="group flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 text-left transition hover:border-orange-400/20 hover:bg-white/[0.04]"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-400/10 text-orange-300 transition group-hover:bg-orange-400/15">
              <card.icon size={17} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-zinc-200">{card.title}</div>
              <div className="mt-0.5 text-xs text-zinc-500">{card.description}</div>
            </div>
          </button>
        ))}
      </div>

      {/* Connect Cards */}
      <div className="mb-10 grid w-full max-w-2xl grid-cols-3 gap-3">
        {CONNECT_CARDS.map((card) => (
          <button
            key={card.title}
            type="button"
            className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.01] p-5 text-center transition hover:border-white/10 hover:bg-white/[0.03]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.04] text-zinc-400">
              <card.icon size={18} />
            </div>
            <div>
              <div className="text-xs font-medium text-zinc-300">{card.title}</div>
              <div className="mt-1 text-[11px] text-zinc-600">{card.description}</div>
            </div>
          </button>
        ))}
      </div>

      {/* Chat Input Bar */}
      <div className="w-full max-w-2xl">
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 transition focus-within:border-orange-400/30 focus-within:bg-white/[0.05]">
          <Zap size={16} className="shrink-0 text-orange-400" />
          <input
            type="text"
            autoFocus
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder="Descreva sua tarefa. @ para mencionar arquivos..."
            className="flex-1 bg-transparent text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleQuickSubmit();
              }
            }}
          />
          <button
            type="button"
            onClick={handleQuickSubmit}
            disabled={!quickInput.trim()}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-400/20 text-orange-300 transition hover:bg-orange-400/30 disabled:opacity-30"
          >
            <SendHorizonal size={14} />
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] text-zinc-600">
          Pressione Enter para enviar · O agente acessa arquivos do workspace
        </p>
      </div>

      {/* Recent Sessions */}
      {sessions.length > 0 && (
        <div className="mt-12 w-full max-w-2xl">
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-600">
            Conversas recentes
          </h3>
          <div className="space-y-1">
            {sessions.slice(0, 5).map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => onOpenChat(session.id)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.04]"
              >
                <MessageSquareText size={14} className="shrink-0 text-zinc-600" />
                <span className="flex-1 truncate text-sm text-zinc-400">{session.title}</span>
                <span className="shrink-0 text-[11px] text-zinc-600">{session.messageCount} msg</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
