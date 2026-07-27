const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const { OrchestratorDatabase } = require("../dist/main/orchestrator/database");
const { TaskStore } = require("../dist/main/orchestrator/task-store");
const { RunStore } = require("../dist/main/orchestrator/run-store");
const { BenchmarkService } = require("../dist/main/orchestrator/benchmark-service");
const { Dispatcher } = require("../dist/main/orchestrator/dispatcher");
const { QaService } = require("../dist/main/orchestrator/qa-service");
const { ReviewerService } = require("../dist/main/orchestrator/reviewer-service");
const { OrchestratorController } = require("../dist/main/orchestrator/orchestrator-controller");
const { classifyPermissionRisk } = require("../dist/main/services/permission-rules");

const tempRoots = [];
const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function pass(name) {
  results.push({ ok: true, name });
  console.log(`[PASS] ${name}`);
}

function makeTempDir(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function runGit(cwd, args) {
  execFileSync("git", args, { cwd, stdio: "ignore", windowsHide: true });
}

function createProject(options = {}) {
  const root = makeTempDir("zeta-stage24-project-");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "src", "index.ts"), "export const value = 1;\n", "utf8");
  writeJson(path.join(root, "package.json"), {
    name: options.name || "stage24-project",
    version: "1.0.0",
    scripts: {
      build: options.buildFails ? "node -e \"process.exit(1)\"" : "node -e \"process.exit(0)\""
    }
  });

  if (options.git) {
    runGit(root, ["init"]);
    runGit(root, ["config", "user.email", "stage24@example.local"]);
    runGit(root, ["config", "user.name", "Stage 24"]);
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "initial"]);
    fs.appendFileSync(path.join(root, "src", "index.ts"), "export const changed = true;\n", "utf8");
  }

  return root;
}

function appSettings(overrides = {}) {
  return {
    grpcTarget: "127.0.0.1:50051",
    provider: "openai",
    model: "gpt-4o-mini",
    baseUrl: "",
    apiKey: "",
    firecrawlApiKey: "",
    permissionMode: "perguntar",
    language: "pt-BR",
    syncEnvFile: false,
    sendModelOverGrpc: false,
    validateBeforeSend: false,
    autoFallbackModel: true,
    killPortOnStop: false,
    ...overrides
  };
}

class FakeGrpcClient {
  constructor(handler) {
    this.handler = handler;
    this.calls = [];
  }

  async sendMessage(payload, askPermission, emitToolEvent) {
    this.calls.push(payload);
    emitToolEvent?.({
      id: `fake-tool-${this.calls.length}`,
      kind: "info",
      toolName: "fake.grpc",
      status: "success",
      title: "Fake gRPC",
      summary: payload.model || "",
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString()
    });
    return this.handler(payload, this.calls.length);
  }
}

function makeHarness(handler) {
  const root = makeTempDir("zeta-stage24-db-");
  const database = new OrchestratorDatabase(path.join(root, "orchestrator.sqlite"));
  const taskStore = new TaskStore(database);
  const runStore = new RunStore(database);
  const benchmarkService = new BenchmarkService(database);
  const fakeClient = new FakeGrpcClient(handler);
  const dispatcher = new Dispatcher(taskStore, runStore, fakeClient, 2);
  const qaService = new QaService(taskStore, runStore);
  const reviewerService = new ReviewerService(taskStore, runStore, dispatcher);
  const controller = new OrchestratorController(database, taskStore, runStore, benchmarkService, dispatcher, qaService, reviewerService);
  return { controller, taskStore, runStore, benchmarkService, fakeClient, database };
}

function createPlan(controller, projectPath, settings, overrides = {}) {
  return controller.createPlan({
    mission: overrides.mission || "Corrigir fluxo backend com validacao final",
    projectPath,
    projectName: path.basename(projectPath),
    taskType: overrides.taskType || "backend",
    priority: overrides.priority || "high",
    stack: ["node", "typescript"],
    knownFiles: ["src/index.ts"],
    allowedFiles: ["src/index.ts"],
    blockedFiles: ["node_modules", "dist", ".git"],
    acceptanceCriteria: ["Build passa", "Relatorio final auditavel"],
    ceoAgent: overrides.ceoAgent,
    agentModels: overrides.agentModels,
    availableModels: overrides.availableModels,
    settings
  });
}

async function executePlan(controller, planId, settings, approvals) {
  controller.approvePlan(planId);
  return await controller.executePlan(
    planId,
    settings,
    async (request) => {
      approvals.push(request);
      return "y";
    }
  );
}

function okResponse(payload) {
  if (String(payload.text || "").includes("Voce esta participando de um benchmark read-only")) {
    const model = String(payload.model || "");
    if (model.includes("deepseek-chat")) {
      return {
        ok: true,
        message: JSON.stringify({
          arquivos_relevantes: ["src/index.ts"],
          entendimento: "Projeto Node.js com TypeScript e fluxo simples de validacao. A tarefa deve preservar contratos existentes, limitar alteracoes aos arquivos permitidos e validar build antes da entrega final.",
          plano: ["Ler arquivos conhecidos", "Identificar contrato atual", "Aplicar menor alteracao segura", "Validar build"],
          riscos: ["regressao de contrato", "alteracao fora do escopo"],
          perguntas: [],
          confianca: 94
        }),
        promptTokens: 18,
        completionTokens: 16
      };
    }
    if (model.includes("nemotron")) {
      return {
        ok: true,
        message: JSON.stringify({
          arquivos_relevantes: ["src/index.ts", "src/inventado.ts"],
          entendimento: "Projeto analisado parcialmente.",
          plano: ["Editar arquivo"],
          riscos: [],
          perguntas: [],
          confianca: 70
        }),
        promptTokens: 18,
        completionTokens: 8
      };
    }
    return {
      ok: true,
      message: JSON.stringify({
        arquivos_relevantes: ["src/index.ts"],
        entendimento: "Resposta curta para benchmark.",
        plano: ["Ler arquivo"],
        riscos: [],
        perguntas: [],
        confianca: 60
      }),
      promptTokens: 18,
      completionTokens: 8
    };
  }

  if (String(payload.text || "").includes("[REVIEWER ZETA AI]")) {
    return {
      ok: true,
      message: "REVIEW_STATUS: PASS\nACHADOS:\nRISCO_RESIDUAL: baixo",
      promptTokens: 20,
      completionTokens: 8
    };
  }
  if (/Papel: (Senior|Dev Fullstack|Dev Pleno)/.test(String(payload.text || ""))) {
    fs.appendFileSync(path.join(payload.workspacePath, "src", "index.ts"), `export const run${Date.now()} = true;\n`, "utf8");
  }
  return {
    ok: true,
    message: "Implementacao concluida com evidencia local.",
    promptTokens: 30,
    completionTokens: 12
  };
}

async function testGitTypescriptFlowAndPermission() {
  const project = createProject({ git: true });
  const settings = appSettings({ permissionMode: "perguntar" });
  const approvals = [];
  const harness = makeHarness(okResponse);
  const plan = createPlan(harness.controller, project, settings);
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(result.ok, "Fluxo com Git e TypeScript deveria concluir.");
  assert(result.finalReport.status === "completed", "Relatorio final deveria ser completed.");
  assert(result.finalReport.modelsUsed.some((item) => item.provider === "openai" && item.model === "gpt-4o-mini"), "Relatorio final nao registrou modelo usado.");
  assert(approvals.some((request) => request.command === "npm run build"), "Permissao QA nao mostrou comando real npm run build.");
  assert(harness.fakeClient.calls.some((call) => call.model === "gpt-4o-mini"), "Execucao nao usou modelo configurado.");
  harness.database.close();
  pass("Projeto TypeScript com Git, permissao real, fluxo e relatorio auditavel");
}

async function testProjectWithoutGitUsesSnapshotReview() {
  const project = createProject({ git: false });
  const settings = appSettings({ permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness(okResponse);
  try {
    const plan = createPlan(harness.controller, project, settings, { mission: "Validar projeto sem Git" });
    const result = await executePlan(harness.controller, plan.planId, settings, approvals);

    assert(result.ok, "Projeto sem Git deve usar snapshot seguro no Reviewer.");
    assert(result.finalReport.status === "completed", "Projeto sem Git deveria concluir com snapshot.");
    const reviewRuns = harness.taskStore.list().filter((task) => task.taskType === "review");
    const reviewRun = reviewRuns.flatMap((task) => harness.runStore.list(task.id))[0];
    const messages = reviewRun ? harness.runStore.listMessages(reviewRun.id).map((item) => item.content).join("\n") : "";
    assert(/Snapshot sem Git|Snapshot de arquivos/i.test(messages), "Reviewer sem Git nao registrou snapshot auditavel.");
    pass("Projeto sem Git usa snapshot auditavel no Reviewer");
  } finally {
    harness.database.close();
  }
}

function testBenchmarkRankingAndPremiumBlock() {
  const project = createProject({ git: false });
  const harness = makeHarness(okResponse);
  const service = harness.benchmarkService;
  const settings = appSettings({ provider: "openai", model: "gpt-5.5" });
  const candidates = service.createCandidateRuns(settings, "benchmark read-only");

  assert(candidates.length > 0, "Benchmark nao gerou candidatos.");
  assert(!candidates.some((item) => item.provider === "openai" && item.model === "gpt-5.5"), "GPT 5.5 entrou como candidato de benchmark.");

  const response = JSON.stringify({
    arquivos_relevantes: ["src/index.ts"],
    entendimento: "Projeto simples para validar ranking final do orquestrador local com evidencia suficiente.",
    plano: ["Ler arquivo", "Validar build", "Reportar risco"],
    riscos: ["regressao"],
    perguntas: [],
    confianca: 90
  }) + "\n".repeat(4) + "Contexto adicional para superar resposta curta no scoring deterministico.";

  const evaluated = service.evaluateCandidate({
    provider: "openai",
    model: "gpt-4o-mini",
    response,
    knownFiles: ["src/index.ts"]
  });
  const ranking = service.persistRanking({
    projectPath: project,
    projectName: "benchmark-project",
    stack: ["node"],
    taskType: "backend",
    results: [evaluated]
  });

  assert(ranking.selected?.model === "gpt-4o-mini", "Ranking nao salvou o modelo esperado.");
  assert(ranking.ranking.length === 1, "Ranking deveria conter um resultado.");

  let blocked = false;
  try {
    service.persistRanking({
      projectPath: project,
      projectName: "benchmark-project",
      stack: ["node"],
      taskType: "backend",
      results: [{ ...evaluated, provider: "openai", model: "gpt-5.5" }]
    });
  } catch {
    blocked = true;
  }
  assert(blocked, "Persistencia permitiu GPT 5.5 como candidato.");
  harness.database.close();
  pass("Benchmark salva ranking e bloqueia GPT 5.5 como candidato");
}

async function testFirstModelFailureStopsFlow() {
  const project = createProject({ git: true });
  const settings = appSettings({ permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness((_payload, callNumber) => {
    if (callNumber === 1) return { ok: false, message: "Falha simulada no primeiro modelo." };
    return okResponse(_payload);
  });
  const plan = createPlan(harness.controller, project, settings, { mission: "Simular falha inicial de modelo" });
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(!result.ok, "Falha do primeiro modelo deveria interromper o fluxo.");
  assert(result.results[0]?.message.includes("Falha simulada"), "Resultado nao registrou a falha simulada.");
  harness.database.close();
  pass("Falha no primeiro modelo interrompe e registra erro");
}

async function testProviderErrorTextStopsFlow() {
  const project = createProject({ git: true });
  const settings = appSettings({ permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness(() => ({
    ok: true,
    message: "API Error: 429 {\"error\":{\"message\":\"Rate limit exceeded: free-models-per-day\"}}",
    promptTokens: 0,
    completionTokens: 0
  }));
  const plan = createPlan(harness.controller, project, settings, { mission: "Simular rate limit do provider" });
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(!result.ok, "Erro textual do provider deveria interromper o fluxo.");
  assert(result.results.some((item) => /free-models-per-day/.test(item.message)), "Rate limit do provider nao foi registrado.");
  harness.database.close();
  pass("Erro textual do provider interrompe e registra falha");
}

async function testPremiumEscalation() {
  const project = createProject({ git: true });
  const settings = appSettings({ permissionMode: "perguntar" });
  const approvals = [];
  const harness = makeHarness(okResponse);
  const plan = createPlan(harness.controller, project, settings, {
    mission: "Corrigir fluxo critico de dinheiro com risco de seguranca",
    priority: "critical",
    taskType: "security"
  });
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(result.ok, "Fluxo critico com escalonamento premium deveria concluir.");
  assert(approvals.some((request) => request.toolName === "premium.model"), "Escalonamento premium nao pediu aprovacao.");
  assert(result.finalReport.premiumUsed, "Relatorio final nao marcou uso premium.");
  assert(harness.fakeClient.calls.some((call) => call.model === "gpt-5.5"), "Execucao premium nao usou GPT 5.5.");
  harness.database.close();
  pass("Escalonamento premium exige aprovacao e aparece no relatorio");
}

async function testAvailableModelDelegation() {
  const project = createProject({ git: true });
  const settings = appSettings({ provider: "openai", model: "gpt-4o-mini", permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness(okResponse);
  const availableModels = [
    { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" },
    { provider: "deepseek", model: "deepseek-chat" },
    { provider: "openai", model: "gpt-4.1-mini" }
  ];
  const plan = createPlan(harness.controller, project, settings, {
    mission: "Validar lista de modelos disponiveis para delegacao",
    ceoAgent: { role: "ceo", provider: "openai", model: "gpt-4o" },
    availableModels
  });
  const selected = plan.ctoPlan.selectedModels;
  const tasks = plan.ctoPlan.tasks;
  const implementationTask = tasks.find((task) => task.role === "senior");
  const reviewerTask = tasks.find((task) => task.role === "reviewer");
  const ctoTask = tasks.find((task) => task.role === "cto");
  const benchmarkTasks = tasks.filter((task) => task.title.startsWith("Benchmark:"));
  const allowedKeys = new Set(availableModels.map((item) => `${item.provider}:${item.model}`));

  assert(selected.some((item) => item.role === "ceo" && item.provider === "openai" && item.model === "gpt-4o"), "CEO escolhido nao apareceu no plano.");
  assert(ctoTask?.provider === "openai" && ctoTask?.model === "gpt-4o", "CTO deveria herdar o modelo do CEO.");
  assert(ctoTask?.prompt.includes("Modelos disponiveis para delegacao"), "Prompt do CTO nao recebeu a lista de modelos disponiveis.");
  assert(ctoTask?.prompt.includes("openrouter/nvidia/nemotron-3-super-120b-a12b:free"), "Prompt do CTO nao recebeu modelo disponivel esperado.");
  assert(ctoTask?.prompt.includes("Diretriz do CEO para prompts"), "Prompt do CTO nao recebeu diretriz do CEO para engenharia de prompt.");
  assert(ctoTask?.prompt.includes("economico em tokens"), "Prompt do CTO nao recebeu regra de economia de tokens.");
  assert(benchmarkTasks.length === availableModels.length, "Plano nao criou tarefa real de benchmark para cada modelo disponivel.");
  assert(allowedKeys.has(`${implementationTask?.provider}:${implementationTask?.model}`), "Implementacao nao escolheu modelo dentro da lista disponivel.");
  assert(allowedKeys.has(`${reviewerTask?.provider}:${reviewerTask?.model}`), "Reviewer nao escolheu modelo dentro da lista disponivel.");

  const result = await executePlan(harness.controller, plan.planId, settings, approvals);
  assert(result.ok, "Fluxo com lista de modelos disponiveis deveria concluir.");
  assert(harness.fakeClient.calls.every((call) => availableModels.some((item) => item.model === call.model) || call.model === "gpt-4o"), "Execucao usou modelo fora da lista disponivel.");
  assert(benchmarkTasks.every((task) => harness.fakeClient.calls.some((call) => call.model === task.model && String(call.text || "").includes("benchmark read-only"))), "Nem todos os candidatos responderam o benchmark real.");

  const benchmarkProject = harness.benchmarkService.findProjectByPath(project);
  const ranking = benchmarkProject ? harness.benchmarkService.listProjectBenchmarks(benchmarkProject.id, "backend") : [];
  const implementationAfterBenchmark = implementationTask ? harness.taskStore.get(implementationTask.id) : null;
  assert(ranking.length === availableModels.length, "Ranking do benchmark nao foi persistido para todos os candidatos.");
  assert(ranking[0]?.model === "deepseek-chat", "Benchmark nao selecionou o modelo de maior pontuacao esperada.");
  assert(implementationAfterBenchmark?.model === ranking[0]?.model, "Tarefa de implementacao nao foi atualizada com o vencedor do benchmark.");
  harness.database.close();
  pass("CEO escolhido e lista de modelos disponiveis sao respeitados na delegacao");
}

function testAutomaticTaskTypeForLandingPage() {
  const project = makeTempDir("zeta-stage24-empty-project-");
  const settings = appSettings({ provider: "gemini", model: "gemma-4-31b-it", permissionMode: "permitir" });
  const harness = makeHarness(okResponse);
  const availableModels = [
    { provider: "gemini", model: "gemini-3-flash-preview" },
    { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" }
  ];
  const plan = harness.controller.createPlan({
    mission: "crie uma landing page de apresentacao para o zeta ai desktop e orquestrador",
    projectPath: project,
    projectName: path.basename(project),
    ceoAgent: { role: "ceo", provider: "gemini", model: "gemma-4-31b-it" },
    availableModels,
    settings
  });
  const implementationTask = plan.ctoPlan.tasks.find((task) => task.role === "fullstack");
  const ctoTask = plan.ctoPlan.tasks.find((task) => task.role === "cto");

  assert(implementationTask?.taskType === "frontend", "Landing page em modo automatico deveria virar frontend.");
  assert(implementationTask?.prompt.includes("Workspace vazio"), "Prompt de implementacao nao sinalizou workspace vazio.");
  assert(ctoTask?.prompt.includes("gemini/gemini-3-flash-preview"), "Prompt do CTO nao restringiu modelos disponiveis.");
  harness.database.close();
  pass("Tipo automatico infere landing page e contexto de workspace vazio");
}

async function testQaFailure() {
  const project = createProject({ git: true, buildFails: true });
  const settings = appSettings({ permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness(okResponse);
  const plan = createPlan(harness.controller, project, settings, { mission: "Simular QA falhando" });
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(!result.ok, "QA falhando deveria interromper fluxo.");
  assert(result.results.some((item) => /QA falhou/.test(item.message)), "Falha de QA nao foi registrada.");
  harness.database.close();
  pass("QA falhando bloqueia entrega");
}

async function testReviewerBlocksCriticalFinding() {
  const project = createProject({ git: true });
  const settings = appSettings({ permissionMode: "permitir" });
  const approvals = [];
  const harness = makeHarness((payload) => {
    if (String(payload.text || "").includes("[REVIEWER ZETA AI]")) {
      return {
        ok: true,
        message: "REVIEW_STATUS: FAIL\nACHADOS:\n- severidade: critica\n  arquivo: src/index.ts\n  linha: 1\n  motivo: quebra de contrato\nRISCO_RESIDUAL: alto"
      };
    }
    return okResponse(payload);
  });
  const plan = createPlan(harness.controller, project, settings, { mission: "Simular reviewer bloqueando entrega" });
  const result = await executePlan(harness.controller, plan.planId, settings, approvals);

  assert(!result.ok, "Reviewer com achado critico deveria bloquear.");
  assert(result.results.some((item) => /Reviewer encontrou achado critico/.test(item.message)), "Bloqueio do reviewer nao foi registrado.");
  harness.database.close();
  pass("Reviewer bloqueia entrega com achado critico");
}

function testDestructivePermissionRisk() {
  const risk = classifyPermissionRisk("Permitir comando?", "Remove-Item -Recurse -Force .\\dist");
  assert(risk.level === "alto", "Comando destrutivo nao foi classificado como alto risco.");
  assert(risk.canRemember === false, "Comando alto risco nao pode ser lembrado.");
  assert(/Remove-Item/.test(risk.command || ""), "Risco nao preservou comando real.");
  pass("Comando destrutivo e classificado como alto risco com comando real");
}

async function main() {
  try {
    await testGitTypescriptFlowAndPermission();
    await testProjectWithoutGitUsesSnapshotReview();
    testBenchmarkRankingAndPremiumBlock();
    await testFirstModelFailureStopsFlow();
    await testProviderErrorTextStopsFlow();
    await testPremiumEscalation();
    await testAvailableModelDelegation();
    testAutomaticTaskTypeForLandingPage();
    await testQaFailure();
    await testReviewerBlocksCriticalFinding();
    testDestructivePermissionRisk();
    console.log(`\nEtapa 24 smoke tests: ${results.length} cenario(s) aprovados.`);
  } finally {
    for (const root of tempRoots.reverse()) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
