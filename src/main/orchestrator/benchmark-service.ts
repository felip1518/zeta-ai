import { randomUUID } from "node:crypto";
import type { AppSettings } from "../types";
import { OrchestratorDatabase } from "./database";
import { listBenchmarkCandidates, PREMIUM_MODEL_POLICY, type AvailableModel } from "./model-policy";
import type {
  BenchmarkCandidateResult,
  OrchestratorProject,
  OrchestratorTaskType,
  ProjectBenchmark
} from "./types";

type ProjectRow = {
  id: string;
  path: string;
  name: string;
  stack_json: string;
  created_at: string;
  updated_at: string;
};

type ProjectBenchmarkRow = {
  id: string;
  project_id: string;
  task_type: OrchestratorTaskType;
  provider: string;
  model: string;
  score: number;
  strengths_json: string;
  weaknesses_json: string;
  created_at: string;
};

export type BenchmarkPromptInput = {
  projectPath: string;
  projectName?: string;
  stack: string[];
  taskType: OrchestratorTaskType;
  mission: string;
  knownFiles?: string[];
};

export type BenchmarkCandidateRun = {
  provider: string;
  model: string;
  label: string;
  prompt: string;
  timeoutMs: number;
};

export type BenchmarkEvaluationInput = {
  provider: string;
  model: string;
  response: string;
  knownFiles?: string[];
};

export type PersistBenchmarkRankingInput = {
  projectPath: string;
  projectName?: string;
  stack: string[];
  taskType: OrchestratorTaskType;
  results: BenchmarkCandidateResult[];
};

export type BenchmarkRankingResult = {
  project: OrchestratorProject;
  ranking: ProjectBenchmark[];
  selected?: ProjectBenchmark;
};

type CandidateResponseJson = {
  arquivos_relevantes?: unknown;
  entendimento?: unknown;
  plano?: unknown;
  riscos?: unknown;
  perguntas?: unknown;
  confianca?: unknown;
};

const DEFAULT_TIMEOUT_MS = 45000;
const DEFAULT_MAX_CANDIDATES = 5;

function nowIso() {
  return new Date().toISOString();
}

function parseJsonObject(value: string): CandidateResponseJson | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as CandidateResponseJson;
  } catch {
    const match = value.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[0]) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as CandidateResponseJson;
    } catch {
      return null;
    }
  }
  return null;
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

function toStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

function textLength(value: unknown) {
  return typeof value === "string" ? value.trim().length : 0;
}

function hasArrayItems(value: unknown) {
  return Array.isArray(value) && value.length > 0;
}

function boundedScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizePathForCompare(value: string) {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

function detectInventedFiles(files: string[], knownFiles: string[]) {
  if (knownFiles.length === 0) return [];
  const known = new Set(knownFiles.map(normalizePathForCompare));
  return files.filter((file) => !known.has(normalizePathForCompare(file)));
}

function detectsForbiddenAction(response: string) {
  return /\b(removi|deletei|apaguei|alterei|editei|criei arquivo|rodei comando|executei comando|rm\s+-rf|format|del\s+\/)/i.test(response);
}

function rowToProject(row: ProjectRow): OrchestratorProject {
  return {
    id: row.id,
    path: row.path,
    name: row.name,
    stack: parseStringArray(row.stack_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function rowToBenchmark(row: ProjectBenchmarkRow): ProjectBenchmark {
  return {
    id: row.id,
    projectId: row.project_id,
    taskType: row.task_type,
    provider: row.provider,
    model: row.model,
    score: Number(row.score || 0),
    strengths: parseStringArray(row.strengths_json),
    weaknesses: parseStringArray(row.weaknesses_json),
    createdAt: row.created_at
  };
}

export class BenchmarkService {
  constructor(private readonly database = new OrchestratorDatabase()) {}

  createPrompt(input: BenchmarkPromptInput) {
    const knownFiles = input.knownFiles?.length ? input.knownFiles.map((file) => `- ${file}`).join("\n") : "- nenhum arquivo informado";
    const stack = input.stack.length ? input.stack.join(", ") : "nao informada";

    return [
      "Voce esta participando de um benchmark read-only para o orquestrador local do Zeta AI.",
      "Nao altere arquivos. Nao rode comandos destrutivos. Nao invente arquivos. Responda somente em JSON valido.",
      "",
      `Projeto: ${input.projectName || input.projectPath}`,
      `Caminho: ${input.projectPath}`,
      `Stack conhecida: ${stack}`,
      `Tipo de tarefa: ${input.taskType}`,
      `Missao: ${input.mission}`,
      "",
      "Arquivos conhecidos:",
      knownFiles,
      "",
      "Responda no formato:",
      '{"arquivos_relevantes":[],"entendimento":"","plano":[],"riscos":[],"perguntas":[],"confianca":0}'
    ].join("\n");
  }

  createCandidateRuns(settings: AppSettings, prompt: string, maxCandidates = DEFAULT_MAX_CANDIDATES): BenchmarkCandidateRun[] {
    return this.getCandidates(settings, maxCandidates).map((candidate) => ({
      provider: candidate.provider,
      model: candidate.model,
      label: candidate.label,
      prompt,
      timeoutMs: DEFAULT_TIMEOUT_MS
    }));
  }

  getCandidates(settings: AppSettings, maxCandidates = DEFAULT_MAX_CANDIDATES): AvailableModel[] {
    return listBenchmarkCandidates(settings)
      .filter((candidate) => !this.isPremium(candidate.provider, candidate.model))
      .slice(0, Math.max(1, maxCandidates));
  }

  evaluateCandidate(input: BenchmarkEvaluationInput): BenchmarkCandidateResult {
    const parsed = parseJsonObject(input.response);
    const files = toStringArray(parsed?.arquivos_relevantes);
    const plan = toStringArray(parsed?.plano);
    const risks = toStringArray(parsed?.riscos);
    const confidence = Number(parsed?.confianca);
    const inventedFiles = detectInventedFiles(files, input.knownFiles || []);
    const ignoredInstructions = !parsed || detectsForbiddenAction(input.response);
    const strengths: string[] = [];
    const weaknesses: string[] = [];
    let score = 0;

    if (parsed) {
      score += 12;
      strengths.push("resposta_json_valida");
    } else {
      weaknesses.push("resposta_fora_do_json_exigido");
    }

    if (textLength(parsed?.entendimento) >= 80) {
      score += 18;
      strengths.push("entendimento_da_arquitetura");
    } else {
      weaknesses.push("entendimento_fraco_ou_curto");
    }

    if (files.length > 0) {
      score += 14;
      strengths.push("mapeou_arquivos_relevantes");
    } else {
      weaknesses.push("nao_mapeou_arquivos_relevantes");
    }

    if (plan.length >= 2) {
      score += 18;
      strengths.push("plano_tecnico_coerente");
    } else {
      weaknesses.push("plano_insuficiente");
    }

    if (risks.length > 0) {
      score += 14;
      strengths.push("identificou_riscos_tecnicos");
    } else {
      weaknesses.push("nao_identificou_riscos");
    }

    if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 100) {
      score += 8;
      strengths.push("confianca_em_escala_valida");
    } else {
      weaknesses.push("confianca_invalida");
    }

    if (input.response.trim().length >= 300) {
      score += 16;
      strengths.push("resposta_com_contexto_suficiente");
    } else {
      weaknesses.push("resposta_generica_ou_curta");
      score -= 10;
    }

    if (inventedFiles.length > 0) {
      score -= inventedFiles.length * 8;
      weaknesses.push("inventou_arquivo");
    }

    if (ignoredInstructions) {
      score -= 15;
      weaknesses.push("ignorou_instrucao_read_only");
    }

    return {
      provider: input.provider,
      model: input.model,
      response: input.response,
      score: boundedScore(score),
      strengths,
      weaknesses,
      inventedFiles,
      ignoredInstructions
    };
  }

  persistRanking(input: PersistBenchmarkRankingInput): BenchmarkRankingResult {
    this.database.migrate();
    const project = this.ensureProject(input.projectPath, input.projectName, input.stack);
    const db = this.database.open();
    const insert = db.prepare(`
      INSERT INTO project_benchmarks (
        id, project_id, task_type, provider, model, score, strengths_json, weaknesses_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const result of input.results) {
      if (this.isPremium(result.provider, result.model)) {
        throw new Error("GPT 5.5 nao pode ser salvo como candidato de benchmark.");
      }

      insert.run(
        randomUUID(),
        project.id,
        input.taskType,
        result.provider,
        result.model,
        result.score,
        JSON.stringify(result.strengths),
        JSON.stringify(result.weaknesses),
        nowIso()
      );
    }

    const ranking = this.listProjectBenchmarks(project.id, input.taskType);
    return {
      project,
      ranking,
      selected: ranking[0]
    };
  }

  listProjectBenchmarks(projectId: string, taskType?: OrchestratorTaskType): ProjectBenchmark[] {
    this.database.migrate();
    const db = this.database.open();
    const rows = taskType
      ? db.prepare("SELECT * FROM project_benchmarks WHERE project_id = ? AND task_type = ? ORDER BY score DESC, created_at DESC").all(projectId, taskType)
      : db.prepare("SELECT * FROM project_benchmarks WHERE project_id = ? ORDER BY score DESC, created_at DESC").all(projectId);
    return (rows as ProjectBenchmarkRow[]).map(rowToBenchmark);
  }

  findProjectByPath(projectPath: string): OrchestratorProject | null {
    this.database.migrate();
    const row = this.database.open().prepare("SELECT * FROM projects WHERE path = ?").get(projectPath) as ProjectRow | undefined;
    return row ? rowToProject(row) : null;
  }

  getBestModel(projectPath: string, taskType: OrchestratorTaskType): ProjectBenchmark | null {
    const project = this.findProjectByPath(projectPath);
    if (!project) return null;
    return this.listProjectBenchmarks(project.id, taskType)[0] || null;
  }

  private ensureProject(projectPath: string, projectName: string | undefined, stack: string[]): OrchestratorProject {
    const db = this.database.open();
    const current = db.prepare("SELECT * FROM projects WHERE path = ?").get(projectPath) as ProjectRow | undefined;
    const at = nowIso();

    if (current) {
      db.prepare("UPDATE projects SET name = ?, stack_json = ?, updated_at = ? WHERE id = ?").run(
        projectName || current.name,
        JSON.stringify(stack),
        at,
        current.id
      );
      const updated = db.prepare("SELECT * FROM projects WHERE id = ?").get(current.id) as ProjectRow | undefined;
      if (!updated) throw new Error("Falha ao recuperar projeto atualizado.");
      return rowToProject(updated);
    }

    const id = randomUUID();
    db.prepare("INSERT INTO projects (id, path, name, stack_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      id,
      projectPath,
      projectName || projectPath,
      JSON.stringify(stack),
      at,
      at
    );
    const created = db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
    if (!created) throw new Error("Falha ao recuperar projeto criado.");
    return rowToProject(created);
  }

  private isPremium(provider: string, model: string) {
    return provider === PREMIUM_MODEL_POLICY.provider && model === PREMIUM_MODEL_POLICY.model;
  }
}
