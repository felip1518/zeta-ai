import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { AppSettings, ProviderId } from "../types";

const PROVIDERS: ProviderId[] = [
  "anthropic",
  "gemini",
  "openai",
  "deepseek",
  "openrouter",
  "ollama",
  "lmstudio",
  "github-models",
  "codex",
  "custom-openai",
  "xai",
  "venice",
  "xiaomi-mimo",
  "groq"
];

const DEFAULT_SETTINGS: AppSettings = {
  grpcTarget: "127.0.0.1:50051",
  provider: "gemini",
  model: "gemini-3-flash-preview",
  baseUrl: "",
  apiKey: "",
  providerApiKeys: {},
  firecrawlApiKey: "",
  permissionMode: "perguntar",
  language: "pt-BR",
  syncEnvFile: true,
  sendModelOverGrpc: false,
  validateBeforeSend: false,
  autoFallbackModel: true,
  killPortOnStop: true,
  thinkingLevel: "medium"
};

export class SettingsStore {
  private readonly filePath: string;
  private readonly secretPath: string;
  private readonly fallbackSecretPath: string;

  constructor() {
    this.filePath = path.join(app.getPath("userData"), "settings.json");
    this.secretPath = path.join(app.getPath("userData"), "settings-secrets.dat");
    this.fallbackSecretPath = path.join(app.getPath("userData"), "settings-secrets.local");
  }

  get(): AppSettings {
    try {
      if (!fs.existsSync(this.filePath)) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      const publicSettings = this.stripSecrets(parsed);
      const migratedSecrets = this.extractSecrets(parsed);
      if (migratedSecrets.apiKey || migratedSecrets.firecrawlApiKey || Object.keys(migratedSecrets.providerApiKeys || {}).length > 0) {
        this.writeSecrets({ ...this.readSecrets(), ...migratedSecrets });
        this.writePublicSettings(publicSettings);
      }
      return this.withActiveProviderKey({ ...DEFAULT_SETTINGS, ...publicSettings, ...this.readSecrets(), validateBeforeSend: false });
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  set(next: Partial<AppSettings>): AppSettings {
    const current = this.get();
    const provider = next.provider || current.provider;
    const providerApiKeys = {
      ...(current.providerApiKeys || {}),
      ...(next.providerApiKeys || {})
    };
    const apiKey = typeof next.apiKey === "string"
      ? next.apiKey
      : provider !== current.provider
        ? providerApiKeys[provider] || ""
        : current.apiKey || "";
    if (provider) providerApiKeys[provider] = apiKey;

    const merged = { ...current, ...next, provider, apiKey, providerApiKeys, validateBeforeSend: false };
    this.writeSecrets(this.extractSecrets(merged));
    this.writePublicSettings(this.stripSecrets(merged));
    return this.withActiveProviderKey(merged);
  }

  secureStorageAvailable() {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  secretStoragePath() {
    return this.secureStorageAvailable() ? this.secretPath : this.fallbackSecretPath;
  }

  private stripSecrets(value: Partial<AppSettings>) {
    const { apiKey: _apiKey, providerApiKeys: _providerApiKeys, firecrawlApiKey: _firecrawlApiKey, ...publicSettings } = value;
    return publicSettings;
  }

  private extractSecrets(value: Partial<AppSettings>) {
    const providerApiKeys = this.normalizeProviderApiKeys(value.providerApiKeys);
    if (value.provider && typeof value.apiKey === "string") {
      providerApiKeys[value.provider] = value.apiKey;
    }

    return {
      apiKey: typeof value.apiKey === "string" ? value.apiKey : "",
      providerApiKeys,
      firecrawlApiKey: typeof value.firecrawlApiKey === "string" ? value.firecrawlApiKey : ""
    };
  }

  private readSecrets(): Pick<AppSettings, "apiKey" | "providerApiKeys" | "firecrawlApiKey"> {
    try {
      if (this.secureStorageAvailable() && fs.existsSync(this.secretPath)) {
        const decrypted = safeStorage.decryptString(fs.readFileSync(this.secretPath));
        const parsed = JSON.parse(decrypted);
        return this.extractSecrets(parsed);
      }

      if (fs.existsSync(this.fallbackSecretPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.fallbackSecretPath, "utf8"));
        return this.extractSecrets(parsed);
      }
    } catch {
      return { apiKey: "", providerApiKeys: {}, firecrawlApiKey: "" };
    }

    return { apiKey: "", providerApiKeys: {}, firecrawlApiKey: "" };
  }

  private writeSecrets(secrets: Pick<AppSettings, "apiKey" | "providerApiKeys" | "firecrawlApiKey">) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload = JSON.stringify(this.extractSecrets(secrets));

    if (this.secureStorageAvailable()) {
      fs.writeFileSync(this.secretPath, safeStorage.encryptString(payload));
      if (fs.existsSync(this.fallbackSecretPath)) fs.rmSync(this.fallbackSecretPath, { force: true });
      return;
    }

    fs.writeFileSync(this.fallbackSecretPath, payload, { encoding: "utf8", mode: 0o600 });
  }

  private normalizeProviderApiKeys(value: unknown): Partial<Record<ProviderId, string>> {
    if (!value || typeof value !== "object") return {};
    const raw = value as Record<string, unknown>;
    return PROVIDERS.reduce<Partial<Record<ProviderId, string>>>((acc, provider) => {
      if (typeof raw[provider] === "string") acc[provider] = raw[provider] as string;
      return acc;
    }, {});
  }

  private withActiveProviderKey(settings: AppSettings): AppSettings {
    const providerApiKeys = this.normalizeProviderApiKeys(settings.providerApiKeys);
    const activeKey = providerApiKeys[settings.provider] ?? settings.apiKey ?? "";
    return { ...settings, providerApiKeys, apiKey: activeKey, grpcTarget: "127.0.0.1:50051", validateBeforeSend: false };
  }

  private writePublicSettings(settings: Partial<AppSettings>) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(settings, null, 2), "utf8");
  }

  path() {
    return this.filePath;
  }
}
