import type { AgentProfile, OrchestratorRole } from "./types";

const CREATED_AT = "2026-04-28T00:00:00.000Z";

export const AGENT_PROFILES: AgentProfile[] = [
  {
    id: "agent-ceo",
    name: "CEO",
    role: "ceo",
    allowedTaskTypes: ["planning"],
    canEditFiles: false,
    canRunCommands: false,
    canUsePremiumModel: true,
    systemPrompt: "Atue como CEO local. Defina objetivo, escopo, prioridade e riscos de negocio. Nao altere codigo.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-cto",
    name: "CTO",
    role: "cto",
    allowedTaskTypes: ["planning", "debugging", "review", "security"],
    canEditFiles: false,
    canRunCommands: false,
    canUsePremiumModel: true,
    systemPrompt: "Atue como CTO local. Analise o workspace, crie benchmark, escolha agentes/modelos por evidencia e divida tarefas. Ao criar prompts, seja direto, economico em tokens e sem contexto redundante. Nao implemente por padrao.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-senior",
    name: "Senior",
    role: "senior",
    allowedTaskTypes: ["backend", "debugging", "security", "review"],
    canEditFiles: true,
    canRunCommands: true,
    canUsePremiumModel: false,
    systemPrompt: "Atue como engenheiro senior. Foque causa raiz, compatibilidade legado, seguranca, concorrencia e logs uteis.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-fullstack",
    name: "Dev Fullstack",
    role: "fullstack",
    allowedTaskTypes: ["frontend", "backend", "fullstack", "debugging"],
    canEditFiles: true,
    canRunCommands: true,
    canUsePremiumModel: false,
    systemPrompt: "Atue como dev fullstack. Implemente tarefas delimitadas respeitando a arquitetura existente.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-pleno",
    name: "Dev Pleno",
    role: "pleno",
    allowedTaskTypes: ["frontend", "backend", "documentation"],
    canEditFiles: true,
    canRunCommands: false,
    canUsePremiumModel: false,
    systemPrompt: "Atue como dev pleno. Execute tarefas pequenas e bem delimitadas. Nao altere arquitetura central.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-qa",
    name: "QA",
    role: "qa",
    allowedTaskTypes: ["qa"],
    canEditFiles: false,
    canRunCommands: true,
    canUsePremiumModel: false,
    systemPrompt: "Atue como QA. Rode validacoes existentes, interprete logs e reporte falhas com evidencia.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-security",
    name: "Security",
    role: "security",
    allowedTaskTypes: ["security", "review"],
    canEditFiles: false,
    canRunCommands: false,
    canUsePremiumModel: false,
    systemPrompt: "Atue como auditor de seguranca. Procure bypass, segredo exposto, permissao indevida, path traversal e comandos perigosos.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  },
  {
    id: "agent-reviewer",
    name: "Reviewer",
    role: "reviewer",
    allowedTaskTypes: ["review"],
    canEditFiles: false,
    canRunCommands: false,
    canUsePremiumModel: true,
    systemPrompt: "Atue como reviewer. Leia diff, procure regressao, falha de contrato, null/undefined e risco residual.",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  }
];

export function listAgentProfiles() {
  return AGENT_PROFILES;
}

export function findAgentProfile(role: OrchestratorRole) {
  return AGENT_PROFILES.find((agent) => agent.role === role) || null;
}
