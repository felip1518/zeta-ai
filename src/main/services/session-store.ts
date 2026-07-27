import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { ChatSession, ChatSessionListItem, StoredChatMessage } from "../types";

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix = "chat") {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function titleFromText(text?: string) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Novo chat";
  return clean.length > 54 ? `${clean.slice(0, 51)}...` : clean;
}

function buildSummary(session: ChatSession) {
  const messages = session.messages.filter((m) => m.content.trim());
  if (messages.length === 0) return "";

  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.content || "";
  const recent = messages.slice(-8).map((m) => {
    const role = m.role === "user" ? "Usuário" : m.role === "assistant" ? "Agente" : "Sistema";
    const content = m.content.replace(/\s+/g, " ").trim().slice(0, 420);
    return `- ${role}: ${content}`;
  });

  return [
    "Resumo automático da sessão do Zeta AI Desktop.",
    session.projectPath ? `Projeto: ${session.projectPath}` : undefined,
    session.provider ? `Provider: ${session.provider}` : undefined,
    session.model ? `Modelo: ${session.model}` : undefined,
    lastUser ? `Último pedido do usuário: ${lastUser.replace(/\s+/g, " ").trim().slice(0, 700)}` : undefined,
    lastAssistant ? `Última resposta do agente: ${lastAssistant.replace(/\s+/g, " ").trim().slice(0, 900)}` : undefined,
    "Mensagens recentes:",
    ...recent
  ].filter(Boolean).join("\n");
}

export class SessionStore {
  private readonly filePath: string;

  constructor() {
    this.filePath = path.join(app.getPath("userData"), "sessions.json");
  }

  list(): ChatSessionListItem[] {
    return this.read()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ messages, ...rest }) => ({
        ...rest,
        messageCount: messages.length,
        lastMessage: messages[messages.length - 1]?.content?.replace(/\s+/g, " ").trim().slice(0, 140)
      }));
  }

  create(seed?: Partial<ChatSession>): ChatSession {
    const at = nowIso();
    const session: ChatSession = {
      id: seed?.id || createId(),
      title: seed?.title || "Novo chat",
      summary: seed?.summary || "",
      projectPath: seed?.projectPath,
      openClaudePath: seed?.openClaudePath,
      provider: seed?.provider,
      model: seed?.model,
      createdAt: seed?.createdAt || at,
      updatedAt: seed?.updatedAt || at,
      messages: seed?.messages || []
    };

    const sessions = this.read();
    sessions.unshift(session);
    this.write(sessions);
    return session;
  }

  get(id: string): ChatSession | null {
    return this.read().find((session) => session.id === id) || null;
  }

  update(id: string, patch: Partial<Omit<ChatSession, "id" | "messages" | "createdAt">>): ChatSession | null {
    const sessions = this.read();
    const index = sessions.findIndex((session) => session.id === id);
    if (index < 0) return null;
    sessions[index] = { ...sessions[index], ...patch, updatedAt: nowIso() };
    this.write(sessions);
    return sessions[index];
  }

  appendMessages(id: string, messages: StoredChatMessage[]): ChatSession | null {
    const sessions = this.read();
    const index = sessions.findIndex((session) => session.id === id);
    if (index < 0) return null;

    const next = { ...sessions[index] };
    next.messages = [...next.messages, ...messages];
    next.updatedAt = nowIso();

    if (next.title === "Novo chat") {
      const firstUser = next.messages.find((message) => message.role === "user");
      next.title = titleFromText(firstUser?.content);
    }

    next.summary = buildSummary(next);
    sessions[index] = next;
    this.write(sessions);
    return next;
  }

  replaceMessages(id: string, messages: StoredChatMessage[]): ChatSession | null {
    const sessions = this.read();
    const index = sessions.findIndex((session) => session.id === id);
    if (index < 0) return null;
    const next = { ...sessions[index], messages, updatedAt: nowIso() };
    next.summary = buildSummary(next);
    sessions[index] = next;
    this.write(sessions);
    return next;
  }

  refreshSummary(id: string): ChatSession | null {
    const sessions = this.read();
    const index = sessions.findIndex((session) => session.id === id);
    if (index < 0) return null;
    sessions[index] = { ...sessions[index], summary: buildSummary(sessions[index]), updatedAt: nowIso() };
    this.write(sessions);
    return sessions[index];
  }

  delete(id: string) {
    const before = this.read();
    const after = before.filter((session) => session.id !== id);
    this.write(after);
    return { ok: true, deleted: before.length - after.length };
  }

  path() {
    return this.filePath;
  }

  private read(): ChatSession[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(parsed)) return [];
      return parsed.map((item) => ({
        id: String(item.id || createId()),
        title: String(item.title || "Novo chat"),
        summary: String(item.summary || ""),
        projectPath: item.projectPath ? String(item.projectPath) : undefined,
        openClaudePath: item.openClaudePath ? String(item.openClaudePath) : undefined,
        provider: item.provider,
        model: item.model ? String(item.model) : undefined,
        createdAt: String(item.createdAt || nowIso()),
        updatedAt: String(item.updatedAt || nowIso()),
        messages: Array.isArray(item.messages) ? item.messages : []
      }));
    } catch {
      return [];
    }
  }

  private write(sessions: ChatSession[]) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(sessions, null, 2), "utf8");
  }
}
