import type { AppSettings, ProviderId } from "../types";
import { getProviderMeta, getStaticModels } from "../services/provider-registry";
import type { OrchestratorRole, OrchestratorTask, OrchestratorTaskType, PremiumEscalationTrigger, PremiumModelPolicy } from "./types";

export const PREMIUM_MODEL_POLICY: PremiumModelPolicy = {
  provider: "openai",
  model: "gpt-5.5",
  defaultRoles: ["ceo", "cto", "reviewer"],
  canImplement: true,
  implementationMode: "critical_only",
  forbiddenUsages: ["benchmark_candidate", "repetitive_patch", "simple_qa", "boilerplate_generation"],
  escalationTriggers: [
    "failed_attempts",
    "test_failure_after_fix",
    "security_sensitive",
    "money_flow_sensitive",
    "concurrency_sensitive",
    "architecture_change",
    "reviewer_critical",
    "cto_critical",
    "user_explicit_request"
  ],
  maxFailedAttemptsBeforeEscalation: 2
};

export type AvailableModel = {
  provider: string;
  model: string;
  label: string;
  premium: boolean;
  benchmarkCandidate: boolean;
};

export function listAvailableModels(settings: AppSettings): AvailableModel[] {
  const providers: ProviderId[] = [
    settings.provider,
    "gemini",
    "openrouter",
    "deepseek",
    "ollama",
    "lmstudio",
    "github-models",
    "custom-openai"
  ];

  const seen = new Set<string>();
  const models: AvailableModel[] = [];

  for (const provider of providers) {
    const meta = getProviderMeta(provider);
    for (const model of getStaticModels(provider)) {
      const key = `${provider}:${model.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const premium = provider === PREMIUM_MODEL_POLICY.provider && model.id === PREMIUM_MODEL_POLICY.model;
      models.push({
        provider,
        model: model.id,
        label: `${meta.label} - ${model.label}`,
        premium,
        benchmarkCandidate: !premium
      });
    }
  }

  if (settings.model) {
    const key = `${settings.provider}:${settings.model}`;
    if (!seen.has(key)) {
      const premium = settings.provider === PREMIUM_MODEL_POLICY.provider && settings.model === PREMIUM_MODEL_POLICY.model;
      models.unshift({
        provider: settings.provider,
        model: settings.model,
        label: `${getProviderMeta(settings.provider).label} - ${settings.model}`,
        premium,
        benchmarkCandidate: !premium
      });
    }
  }

  return models;
}

export function listBenchmarkCandidates(settings: AppSettings) {
  return listAvailableModels(settings).filter((model) => model.benchmarkCandidate);
}

export function canUsePremiumForRole(role: OrchestratorRole) {
  return PREMIUM_MODEL_POLICY.defaultRoles.includes(role);
}

export function isPremiumModel(provider?: string, model?: string) {
  return provider === PREMIUM_MODEL_POLICY.provider && model === PREMIUM_MODEL_POLICY.model;
}

export function isPremiumTrigger(value?: string): value is PremiumEscalationTrigger {
  return PREMIUM_MODEL_POLICY.escalationTriggers.includes(value as PremiumEscalationTrigger);
}

export function getPremiumEscalationReason(task: OrchestratorTask): PremiumEscalationTrigger | undefined {
  if (isPremiumTrigger(task.premiumEscalatedReason)) return task.premiumEscalatedReason;
  if (task.failedAttempts >= PREMIUM_MODEL_POLICY.maxFailedAttemptsBeforeEscalation) return "failed_attempts";
  if (task.priority === "critical" && task.taskType === "review") return "reviewer_critical";
  if (task.priority === "critical") return "cto_critical";
  return undefined;
}

export function canTaskUsePremium(task: OrchestratorTask, reason?: string) {
  if (task.taskType === "qa" || task.taskType === "planning" || task.taskType === "documentation") return false;
  if (canUsePremiumForRole(task.role) && isPremiumTrigger(reason)) return true;
  return canPremiumImplement({
    role: task.role,
    taskType: task.taskType,
    failedAttempts: task.failedAttempts,
    reason
  });
}

export function canPremiumImplement(args: {
  role: OrchestratorRole;
  taskType: OrchestratorTaskType;
  failedAttempts: number;
  reason?: string;
  userExplicitRequest?: boolean;
}) {
  if (!PREMIUM_MODEL_POLICY.canImplement) return false;
  if (args.userExplicitRequest) return true;
  if (args.failedAttempts >= PREMIUM_MODEL_POLICY.maxFailedAttemptsBeforeEscalation) return true;
  if (!args.reason) return false;
  return PREMIUM_MODEL_POLICY.escalationTriggers.some((trigger) => args.reason === trigger);
}
