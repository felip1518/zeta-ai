import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import fs from "node:fs";
import path from "node:path";
import type { PermissionMode, PermissionRequest, ToolEvent } from "../types";
import { classifyPermissionRisk } from "./permission-rules";
import { maskSensitiveText, safeJsonStringify } from "./security-utils";

export type SendMessagePayload = {
  text: string;
  workspacePath?: string;
  protoPath?: string;
  target?: string;
  sessionId?: string;
  model?: string;
  sendModelOverGrpc?: boolean;
  permissionMode?: PermissionMode;
  permissionPolicy?: ToolPermissionPolicy;
  signal?: AbortSignal;
};

export type ToolPermissionPolicy = {
  denyToolNames?: string[];
  denyCommandIncludes?: string[];
  denyMessage?: string;
};

export type SendMessageResult = {
  ok: boolean;
  message: string;
  promptTokens?: number;
  completionTokens?: number;
};

export type PermissionResolver = (request: PermissionRequest) => Promise<string>;
export type ToolEventEmitter = (event: ToolEvent) => void;
export type TextChunkEmitter = (chunk: string) => void;

type ChatStream = NodeJS.WritableStream &
  NodeJS.ReadableStream & {
    write: (message: unknown, callback?: (error?: Error | null) => void) => boolean;
    end: () => void;
    cancel?: () => void;
  };

type ProtoObject = Record<string, any>;
type ToolStartInfo = {
  toolName: string;
  toolUseId: string;
  argumentsJson: string;
  command: string;
  summary: string;
};

function createId(prefix = "perm") {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function safeStringify(value: unknown) {
  return safeJsonStringify(value);
}

function isProviderFailureMessage(message: string) {
  return /^API Error:/i.test(message.trim())
    || /\brate limit exceeded\b/i.test(message)
    || /\bfree-models-per-day\b/i.test(message)
    || /\binsufficient credits\b/i.test(message)
    || /\binvalid api key\b/i.test(message);
}

function parseJsonObject(value?: string) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed as ProtoObject : null;
  } catch {
    return null;
  }
}

function getStringField(payload: ProtoObject | null, keys: string[]) {
  if (!payload) return "";
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function extractCommandFromToolPayload(payload: ProtoObject) {
  const direct = getStringField(payload, ["command", "cmd", "script", "input", "path", "file_path"]);
  if (direct) return direct.slice(0, 900);

  const parsed = parseJsonObject(String(payload.arguments_json ?? payload.argumentsJson ?? ""));
  const fromArgs = getStringField(parsed, ["command", "cmd", "script", "input", "path", "file_path"]);
  if (fromArgs) return fromArgs.slice(0, 900);

  return "";
}

function summarizeToolPayload(payload: ProtoObject) {
  const command = extractCommandFromToolPayload(payload);
  if (command) return command.slice(0, 400);

  const argsJson = String(payload.arguments_json ?? payload.argumentsJson ?? "").trim();
  if (argsJson) return argsJson.slice(0, 400);

  const input = payload.input ?? payload.args ?? payload.arguments ?? payload.command ?? payload.path ?? payload.file_path;
  if (typeof input === "string") return input.slice(0, 400);
  if (input && typeof input === "object") return safeStringify(input).slice(0, 400);
  return "";
}

function buildToolStartInfo(toolStart: ProtoObject): ToolStartInfo {
  const toolName = String(toolStart.tool_name ?? toolStart.name ?? "ferramenta");
  const toolUseId = String(toolStart.tool_use_id ?? "");
  const argumentsJson = String(toolStart.arguments_json ?? "");
  const command = extractCommandFromToolPayload(toolStart);
  return {
    toolName,
    toolUseId,
    argumentsJson,
    command,
    summary: command || summarizeToolPayload(toolStart)
  };
}

function normalizePermissionReply(mode: PermissionMode | undefined, reply?: string) {
  const clean = String(reply || "").trim();
  if (clean) return clean;
  if (mode === "permitir") return "y";
  if (mode === "negar") return "n";
  return clean || "n";
}

function deniedByPolicy(policy: ToolPermissionPolicy | undefined, toolName: string, command: string) {
  if (!policy) return "";

  const normalizedTool = toolName.trim().toLowerCase();
  const deniedTools = new Set((policy.denyToolNames || []).map((item) => item.trim().toLowerCase()).filter(Boolean));
  if (deniedTools.has(normalizedTool)) {
    return policy.denyMessage || `Ferramenta bloqueada pela politica local: ${toolName}.`;
  }

  const normalizedCommand = command.trim().toLowerCase();
  const deniedCommand = (policy.denyCommandIncludes || [])
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .find((item) => normalizedCommand.includes(item));
  if (deniedCommand) {
    return policy.denyMessage || `Comando bloqueado pela politica local: ${deniedCommand}.`;
  }

  return "";
}

export class OpenClaudeGrpcClient {
  private clients = new Map<string, any>();

  async ensureConnection(protoPath?: string, target = "127.0.0.1:50051") {
    const client = this.getClient(protoPath, target);

    await new Promise<void>((resolve, reject) => {
      client.waitForReady(new Date(Date.now() + 5000), (error: Error | undefined) => {
        if (error) {
          reject(new Error(`Não foi possível conectar ao OpenClaude gRPC em ${target}: ${error.message}`));
          return;
        }
        resolve();
      });
    });

    return { ok: true, message: `Conectado ao gRPC em ${target}.` };
  }

  async sendMessage(payload: SendMessagePayload, askPermission?: PermissionResolver, emitToolEvent?: ToolEventEmitter, emitTextChunk?: TextChunkEmitter): Promise<SendMessageResult> {
    const text = payload.text?.trim();
    const target = payload.target || "127.0.0.1:50051";
    const permissionMode = payload.permissionMode || "perguntar";

    if (!text) {
      return { ok: false, message: "Mensagem vazia." };
    }

    const client = this.getClient(payload.protoPath, target);
    await this.ensureConnection(payload.protoPath, target);

    return await new Promise<SendMessageResult>((resolve) => {
      let resolved = false;
      let accumulatedText = "";
      let promptTokens = 0;
      let completionTokens = 0;
      const toolStarts = new Map<string, ToolStartInfo>();
      let lastToolStart: ToolStartInfo | null = null;

      const finish = (result: SendMessageResult) => {
        if (resolved) return;
        resolved = true;
        payload.signal?.removeEventListener("abort", abortHandler);
        const message = maskSensitiveText(result.message);
        resolve({ ...result, ok: result.ok && !isProviderFailureMessage(message), message });
      };

      let call: ChatStream;
      const abortHandler = () => {
        try {
          call?.cancel?.();
        } catch {
          // Ignore cancel errors; the stream error handler will finish if needed.
        }
        finish({ ok: false, message: "Execução cancelada." });
      };

      try {
        call = client.Chat();
      } catch (error) {
        finish({
          ok: false,
          message: error instanceof Error ? error.message : "Falha ao abrir stream Chat()."
        });
        return;
      }

      if (payload.signal?.aborted) {
        abortHandler();
        return;
      }
      payload.signal?.addEventListener("abort", abortHandler, { once: true });

      call.on("data", async (message: ProtoObject) => {
        try {
          if (message.text_chunk) {
            const chunk = String(message.text_chunk.text ?? "");
            accumulatedText += chunk;
            emitTextChunk?.(chunk);
            return;
          }

          if (message.tool_start) {
            const toolInfo = buildToolStartInfo(message.tool_start);
            if (toolInfo.toolUseId) toolStarts.set(toolInfo.toolUseId, toolInfo);
            lastToolStart = toolInfo;
            emitToolEvent?.({
              id: createId("tool"),
              sessionId: payload.sessionId,
              kind: "tool_start",
              toolName: toolInfo.toolName,
              status: "running",
              title: `Executando ${toolInfo.toolName}`,
              summary: toolInfo.summary,
              details: safeStringify(message.tool_start),
              createdAt: nowIso()
            });
            accumulatedText += `

[Ferramenta] Iniciando: ${toolInfo.toolName}
`;
            return;
          }

          if (message.tool_result) {
            const toolName = String(message.tool_result.tool_name ?? message.tool_result.name ?? "ferramenta");
            const isError = Boolean(message.tool_result.is_error);
            const output = maskSensitiveText(String(message.tool_result.output ?? message.tool_result.result ?? "").trim());
            emitToolEvent?.({
              id: createId("tool"),
              sessionId: payload.sessionId,
              kind: "tool_result",
              toolName,
              status: isError ? "error" : "success",
              title: `${toolName} ${isError ? "falhou" : "concluído"}`,
              summary: output.slice(0, 800),
              details: safeStringify(message.tool_result),
              createdAt: nowIso(),
              completedAt: nowIso()
            });
            accumulatedText += `
[Ferramenta] Resultado de ${toolName}${isError ? " com erro" : ""}.`;
            if (output) accumulatedText += `
${output.slice(0, 4000)}
`;
            return;
          }

          if (message.action_required) {
            const action = message.action_required;
            const question = String(action.question ?? "Permissão solicitada.");
            const promptId = String(action.prompt_id ?? "");
            const toolUseId = String(action.tool_use_id ?? "");
            const storedTool = toolUseId ? toolStarts.get(toolUseId) : lastToolStart;
            const toolName = String(action.tool_name ?? storedTool?.toolName ?? "Permissão");
            const argumentsJson = String(action.arguments_json ?? storedTool?.argumentsJson ?? "");
            const command = extractCommandFromToolPayload({
              tool_name: toolName,
              tool_use_id: toolUseId,
              arguments_json: argumentsJson
            }) || storedTool?.command || "";
            const risk = classifyPermissionRisk(question, command);
            const summary = maskSensitiveText(command || question);
            const policyDenyReason = deniedByPolicy(payload.permissionPolicy, toolName, command);
            accumulatedText += `\n\n[Permissão solicitada] ${question}\n`;
            emitToolEvent?.({
              id: createId("perm-event"),
              sessionId: payload.sessionId,
              kind: "permission",
              toolName,
              status: policyDenyReason ? "error" : "permission",
              title: "Permissão solicitada",
              summary: (policyDenyReason || summary).slice(0, 800),
              details: safeStringify(message.action_required),
              createdAt: nowIso(),
              completedAt: policyDenyReason ? nowIso() : undefined
            });

            let reply = "n";
            const mustAsk = permissionMode === "perguntar" || risk.level === "alto";

            if (policyDenyReason) {
              reply = "n";
              accumulatedText += `[Permissao bloqueada] ${policyDenyReason}\n`;
            } else if (permissionMode === "negar") {
              reply = "n";
            } else if (!mustAsk && permissionMode === "permitir") {
              reply = "y";
            } else if (askPermission) {
              reply = await askPermission({
                requestId: createId(),
                promptId,
                question,
                type: action.type ?? 0,
                toolName,
                toolUseId,
                argumentsJson,
                command,
                risk,
                canRemember: risk.canRemember
              });
              reply = normalizePermissionReply(permissionMode, reply);
            }

            accumulatedText += `[Permissão respondida] ${reply}\n`;

            call.write({
              input: {
                prompt_id: promptId,
                reply
              }
            });
            return;
          }

          if (message.done) {
            const done = message.done;
            promptTokens = Number(done.prompt_tokens ?? 0);
            completionTokens = Number(done.completion_tokens ?? 0);

            finish({
              ok: true,
              message: String(done.full_text ?? "").trim() || accumulatedText.trim() || "Concluído sem texto final.",
              promptTokens,
              completionTokens
            });
            return;
          }

          if (message.error) {
            const rawMessage = String(message.error.message ?? "Erro no OpenClaude.");
            const code = String(message.error.code ?? "").trim();
            const friendly = rawMessage.includes("getGlobalConfig is not defined")
              ? `${rawMessage}

Diagnóstico: erro interno no servidor gRPC do OpenClaude ao entrar no fluxo de ferramentas/configuração. Nesta versão da GUI, o modelo não é enviado pelo ChatRequest por padrão; pare e reinicie o OpenClaude pela GUI para aplicar a correção. Se continuar, teste a mesma tarefa com npm run dev:grpc:cli para confirmar se é bug do OpenClaude local.`
              : rawMessage;

            finish({
              ok: false,
              message: code ? `[${code}] ${friendly}` : friendly
            });
          }
        } catch (error) {
          finish({ ok: false, message: error instanceof Error ? error.message : "Erro ao processar evento gRPC." });
        }
      });

      call.on("error", (error: Error) => {
        finish({ ok: false, message: `Erro gRPC: ${error.message}` });
      });

      call.on("end", () => {
        finish({
          ok: true,
          message: accumulatedText.trim() || "Stream finalizado sem resposta textual.",
          promptTokens,
          completionTokens
        });
      });

      const request: Record<string, unknown> = {
        message: text,
        working_directory: payload.workspacePath || process.cwd(),
        session_id: payload.sessionId || "zeta-ai-desktop-local"
      };

      if (payload.sendModelOverGrpc && payload.model?.trim()) {
        request.model = payload.model.trim();
      }

      call.write({ request });
    });
  }

  private getClient(protoPath?: string, target = "127.0.0.1:50051") {
    const foundProto = this.findProtoPath(protoPath);
    const key = `${target}::${foundProto}`;
    const cached = this.clients.get(key);
    if (cached) return cached;

    const packageDefinition = protoLoader.loadSync(foundProto, {
      keepCase: true,
      longs: String,
      enums: Number,
      defaults: true,
      oneofs: true
    });

    const loadedPackage = grpc.loadPackageDefinition(packageDefinition) as any;
    const AgentService = loadedPackage?.openclaude?.v1?.AgentService;

    if (!AgentService) {
      throw new Error("Service openclaude.v1.AgentService não encontrado no openclaude.proto.");
    }

    const client = new AgentService(target, grpc.credentials.createInsecure());
    this.clients.set(key, client);
    return client;
  }

  private findProtoPath(protoPath?: string) {
    const candidates = [
      protoPath,
      process.env.OPENCLAUDE_PROTO_PATH,
      process.env.OPENCLAUDE_PATH ? path.join(process.env.OPENCLAUDE_PATH, "src", "proto", "openclaude.proto") : undefined,
      path.resolve(process.cwd(), "..", "openclaude-main", "src", "proto", "openclaude.proto"),
      path.resolve(process.cwd(), "openclaude-main", "src", "proto", "openclaude.proto")
    ].filter(Boolean) as string[];

    const found = candidates.find((candidate) => fs.existsSync(candidate));

    if (!found) {
      throw new Error(
        [
          "openclaude.proto não encontrado.",
          "Selecione a pasta raiz do OpenClaude ou defina OPENCLAUDE_PROTO_PATH.",
          "Exemplo: D:\\Meus_Projetos\\zeta_ai_desktop\\openclaude-main\\src\\proto\\openclaude.proto"
        ].join("\n")
      );
    }

    return found;
  }
}
