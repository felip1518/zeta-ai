import fs from "node:fs";
import path from "node:path";

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\b(sk-[A-Za-z0-9_-]{10,})\b/g,
  /\b(sk-or-v1-[A-Za-z0-9_-]{10,})\b/g,
  /\b(AIza[0-9A-Za-z_-]{20,})\b/g,
  /\b(gh[pousr]_[A-Za-z0-9_]{20,})\b/g,
  /\b(github_pat_[A-Za-z0-9_]{20,})\b/g
];

const SECRET_ASSIGNMENT_PATTERN =
  /\b(api[_-]?key|token|secret|authorization|bearer|firecrawl_api_key|openai_api_key|gemini_api_key|google_api_key|github_token|gh_token)\b(\s*[:=]\s*["']?)([^"'\s,}]{6,})/gi;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function maskKnownSecret(secret: string) {
  const clean = String(secret || "").trim();
  if (clean.length <= 8) return "***";
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export function maskSensitiveText(input: unknown, knownSecrets: Array<string | undefined> = []) {
  let text = String(input ?? "");

  for (const secret of knownSecrets) {
    const clean = String(secret || "").trim();
    if (clean.length < 6) continue;
    text = text.replace(new RegExp(escapeRegExp(clean), "g"), maskKnownSecret(clean));
  }

  text = text.replace(SECRET_ASSIGNMENT_PATTERN, (_match, key: string, sep: string) => `${key}${sep}***`);

  for (const pattern of SECRET_VALUE_PATTERNS) {
    text = text.replace(pattern, (value) => maskKnownSecret(value));
  }

  return text;
}

export function safeJsonStringify(value: unknown, knownSecrets: Array<string | undefined> = [], maxLength = 5000) {
  try {
    return maskSensitiveText(JSON.stringify(value, null, 2), knownSecrets).slice(0, maxLength);
  } catch {
    return maskSensitiveText(value, knownSecrets).slice(0, maxLength);
  }
}

export function resolveExistingDirectory(input: string, label: string) {
  const resolved = path.resolve(String(input || "").trim());
  if (!input || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} invalido ou nao encontrado.`);
  }
  return resolved;
}

export function normalizeRelativeProjectPath(value: string) {
  const normalized = String(value || "").trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/g, "");
  if (!normalized || normalized === ".") return ".";
  if (normalized.includes("\0")) throw new Error("Caminho invalido.");
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized)) {
    throw new Error(`Caminho absoluto bloqueado: ${value}`);
  }
  if (normalized.split("/").some((part) => part === ".." || part === ".git")) {
    throw new Error(`Path traversal bloqueado: ${value}`);
  }
  return normalized;
}

export function assertInsideDirectory(root: string, relativePath: string) {
  const normalized = normalizeRelativeProjectPath(relativePath);
  const target = path.resolve(root, normalized);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Caminho fora do workspace bloqueado: ${relativePath}`);
  }
  return normalized;
}

export function sanitizeProjectPathList(root: string, values?: string[]) {
  if (!values?.length) return [];
  const seen = new Set<string>();
  for (const value of values) {
    const normalized = assertInsideDirectory(root, value);
    if (normalized) seen.add(normalized);
  }
  return Array.from(seen);
}
