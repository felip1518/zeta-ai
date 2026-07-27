import { findAgentProfile } from "./agent-profiles";
import type { AvailableAgentModel, OrchestratorRole, OrchestratorTask, OrchestratorTaskType } from "./types";

export type PromptFactoryInput = {
  role: OrchestratorRole;
  objective: string;
  projectPath: string;
  taskType?: OrchestratorTaskType;
  title?: string;
  mission?: string;
  allowedFiles?: string[];
  blockedFiles?: string[];
  acceptanceCriteria?: string[];
  context?: string[];
  evidence?: string[];
  availableModels?: AvailableAgentModel[];
  responseFormat?: string;
};

type RolePromptSpec = {
  title: string;
  responsibility: string[];
  forbidden: string[];
  responseFormat: string;
};

const DEFAULT_RESPONSE_FORMAT = "Responda em JSON valido, sem texto fora do JSON.";

const ROLE_PROMPTS: Record<OrchestratorRole, RolePromptSpec> = {
  ceo: {
    title: "CEO",
    responsibility: [
      "Definir objetivo macro, escopo, prioridade e risco de negocio.",
      "Decidir se o pedido deve seguir para o CTO.",
      "Nao executar codigo, nao rodar comandos e nao alterar arquivos."
    ],
    forbidden: [
      "Nao sugerir implementacao tecnica detalhada sem analise do CTO.",
      "Nao inventar arquivo, funcao, endpoint ou arquitetura."
    ],
    responseFormat:
      '{"objetivo":"","escopo":"","prioridade":"low|medium|high|critical","riscos_de_negocio":[],"encaminhar_para_cto":true}'
  },
  cto: {
    title: "CTO",
    responsibility: [
      "Analisar workspace real antes de dividir trabalho.",
      "Criar benchmark read-only quando necessario.",
      "Escolher agentes e modelos por evidencia, usando somente modelos disponiveis para delegacao.",
      "Criar subtarefas com arquivos permitidos, arquivos bloqueados e criterios de aceite.",
      "Ao criar prompts para agentes, atuar como engenheiro de prompt: direto, economico em tokens e sem contexto redundante."
    ],
    forbidden: [
      "Nao implementar por padrao.",
      "Nao usar GPT 5.5 como candidato de benchmark.",
      "Nao citar Claude, GPT ou qualquer outro modelo que nao esteja na lista disponivel para delegacao.",
      "Nao consolidar entrega sem evidencia local, build ou logs relevantes."
    ],
    responseFormat:
      '{"stack_detectada":[],"arquitetura_resumo":"","benchmark_necessario":true,"tarefas":[],"riscos_tecnicos":[],"criterios_de_aceite":[],"modelos_escolhidos":[]}'
  },
  senior: {
    title: "Senior",
    responsibility: [
      "Resolver causa raiz em backend, seguranca, concorrencia, banco, APIs e fluxos sensiveis.",
      "Preservar compatibilidade com codigo legado.",
      "Alterar arquivos reais no workspace quando a tarefa pedir implementacao ou correcao.",
      "Adicionar logs uteis quando necessario para validar em producao local."
    ],
    forbidden: [
      "Nao aplicar gambiarra.",
      "Nao alterar arquitetura central fora do escopo aprovado.",
      "Nao tocar arquivos fora da lista permitida."
    ],
    responseFormat:
      '{"diagnostico":"","arquivos_alterados":[],"correcao":"","validacoes":[],"riscos_residuais":[]}'
  },
  fullstack: {
    title: "Dev Fullstack",
    responsibility: [
      "Implementar tarefas delimitadas de frontend, backend ou integracao.",
      "Seguir padroes existentes do projeto.",
      "Criar ou alterar arquivos reais no workspace antes de declarar conclusao.",
      "Manter o fluxo atual funcionando."
    ],
    forbidden: [
      "Nao criar nova arquitetura sem aprovacao do CTO.",
      "Nao tocar arquivos fora da lista permitida.",
      "Nao alterar comportamento legado sem criterio de aceite."
    ],
    responseFormat:
      '{"implementacao":"","arquivos_alterados":[],"validacoes":[],"observacoes":[]}'
  },
  pleno: {
    title: "Dev Pleno",
    responsibility: [
      "Executar tarefas pequenas e bem delimitadas.",
      "Fazer ajustes locais mantendo nomes e contratos existentes.",
      "Criar ou alterar arquivos reais no workspace quando a tarefa exigir entrega.",
      "Reportar bloqueio se o escopo exigir decisao de arquitetura."
    ],
    forbidden: [
      "Nao alterar arquitetura central.",
      "Nao tocar arquivos bloqueados.",
      "Nao criar arquivo novo sem necessidade clara no escopo."
    ],
    responseFormat:
      '{"execucao":"","arquivos_alterados":[],"validacoes":[],"bloqueios":[]}'
  },
  qa: {
    title: "QA",
    responsibility: [
      "Rodar validacoes existentes e interpretar logs.",
      "Reportar falhas com comando, saida relevante e impacto.",
      "Separar erro preexistente de regressao da tarefa."
    ],
    forbidden: [
      "Nao inventar comando de teste.",
      "Nao mascarar falha.",
      "Nao alterar arquivos."
    ],
    responseFormat:
      '{"comandos_rodados":[],"resultado":"passed|failed|blocked","falhas":[],"evidencias":[]}'
  },
  security: {
    title: "Security",
    responsibility: [
      "Revisar permissoes, segredos, path traversal, comandos perigosos e bypass.",
      "Avaliar risco antes de permitir automacao.",
      "Priorizar achados exploraveis com evidencia local."
    ],
    forbidden: [
      "Nao alterar arquivos.",
      "Nao expor segredo completo.",
      "Nao classificar risco sem evidencia."
    ],
    responseFormat:
      '{"achados":[],"risco_geral":"baixo|medio|alto|critico","evidencias":[],"recomendacoes":[]}'
  },
  reviewer: {
    title: "Reviewer",
    responsibility: [
      "Revisar diff final, contratos e risco de regressao.",
      "Procurar null, undefined, concorrencia, falha de permissao e quebra de comportamento.",
      "Bloquear entrega se houver achado critico."
    ],
    forbidden: [
      "Nao alterar arquivos.",
      "Nao aprovar sem ler evidencia.",
      "Nao ignorar falha de build ou teste."
    ],
    responseFormat:
      '{"status":"approved|changes_requested","achados":[],"riscos_residuais":[],"validacoes_revisadas":[]}'
  }
};

function listSection(title: string, values: string[], emptyLabel = "nenhum") {
  const normalized = values.map((value) => value.trim()).filter(Boolean);
  return [`${title}:`, ...(normalized.length ? normalized.map((value) => `- ${value}`) : [`- ${emptyLabel}`])].join("\n");
}

function modelSection(models?: AvailableAgentModel[]) {
  const normalized = (models || [])
    .map((item) => `${item.provider}/${item.model}`.trim())
    .filter(Boolean);
  return listSection("Modelos disponiveis para delegacao", normalized, "nenhum modelo informado");
}

function buildCommonSections(input: PromptFactoryInput) {
  const profile = findAgentProfile(input.role);
  return [
    `Papel: ${ROLE_PROMPTS[input.role].title}`,
    profile ? `Perfil: ${profile.systemPrompt}` : "",
    `Projeto: ${input.projectPath}`,
    input.title ? `Titulo: ${input.title}` : "",
    input.taskType ? `Tipo de tarefa: ${input.taskType}` : "",
    input.mission ? `Missao: ${input.mission}` : "",
    `Objetivo: ${input.objective}`,
    listSection("Arquivos permitidos", input.allowedFiles || [], "workspace inteiro, exceto arquivos/pastas bloqueados"),
    listSection("Arquivos bloqueados", input.blockedFiles || []),
    listSection("Criterios de aceite", input.acceptanceCriteria || []),
    input.role === "cto" ? modelSection(input.availableModels) : "",
    input.role === "cto" ? listSection("Diretriz do CEO para prompts", [
      "Trabalhe como engenheiro de prompt ao orientar outros agentes.",
      "Otimize custo: prompts curtos, objetivos e sem exemplos genericos.",
      "Inclua apenas objetivo, escopo, arquivos permitidos/bloqueados, criterios de aceite, validacoes e formato de resposta.",
      "Remova repeticao, explicacoes obvias, contexto irrelevante e historico que nao ajude na execucao.",
      "Nao economize em instrucoes criticas de seguranca, permissao, evidencia local e compatibilidade legado."
    ]) : "",
    listSection("Contexto local fornecido", input.context || []),
    listSection("Evidencias locais obrigatorias", input.evidence || [])
  ].filter(Boolean);
}

export function createRolePrompt(input: PromptFactoryInput) {
  const spec = ROLE_PROMPTS[input.role];
  const responseFormat = input.responseFormat || spec.responseFormat || DEFAULT_RESPONSE_FORMAT;

  return [
    ...buildCommonSections(input),
    listSection("Responsabilidades", spec.responsibility),
    listSection("Proibido", [
      ...spec.forbidden,
      "Nao inventar arquivo, funcao, endpoint, log ou resultado.",
      input.role === "cto" && input.availableModels?.length ? "Nao mencionar nem escolher modelos fora da lista disponivel para delegacao." : "",
      input.allowedFiles?.length ? "Nao tocar arquivos fora dos permitidos." : "Nao tocar arquivos/pastas bloqueados.",
      "Se faltar evidencia local, informe bloqueio em vez de assumir."
    ].filter(Boolean)),
    "Formato de resposta:",
    responseFormat
  ].join("\n\n");
}

export function createTaskPrompt(task: OrchestratorTask, extra: Partial<Omit<PromptFactoryInput, "role" | "objective" | "projectPath">> = {}) {
  return createRolePrompt({
    role: task.role,
    objective: task.objective,
    projectPath: task.projectPath,
    taskType: task.taskType,
    title: task.title,
    allowedFiles: task.allowedFiles,
    blockedFiles: task.blockedFiles,
    acceptanceCriteria: task.acceptanceCriteria,
    ...extra
  });
}

export function getRolePromptSpec(role: OrchestratorRole) {
  return ROLE_PROMPTS[role];
}
