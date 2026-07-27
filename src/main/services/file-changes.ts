import { shell } from "electron";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type FileChangeStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict" | "unknown";

export type FileChange = {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
};

function runGit(cwd: string, args: string[], timeoutMs = 12000) {
  return new Promise<string>((resolve, reject) => {
    execFile("git", args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const message = String(stderr || error.message || "Falha ao executar git.").trim();
        reject(new Error(message));
        return;
      }
      resolve(String(stdout || ""));
    });
  });
}

function normalizePath(input: string) {
  return input.replace(/\\/g, "/").trim();
}

function statusFromPorcelain(code: string): FileChangeStatus {
  if (code.includes("U") || code === "AA" || code === "DD") return "conflict";
  if (code === "??") return "untracked";
  if (code.includes("R")) return "renamed";
  if (code.includes("A")) return "added";
  if (code.includes("D")) return "deleted";
  if (code.includes("M")) return "modified";
  return "unknown";
}

function safeProjectPath(workspacePath?: string) {
  const root = path.resolve(String(workspacePath || ""));
  if (!workspacePath || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error("Selecione uma pasta de projeto válida antes de verificar alterações.");
  }
  return root;
}

function ensureInside(root: string, relativeFile: string) {
  const target = path.resolve(root, relativeFile);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Caminho de arquivo fora do projeto bloqueado.");
  }
  return target;
}

async function isGitRepo(root: string) {
  try {
    const result = (await runGit(root, ["rev-parse", "--is-inside-work-tree"], 5000)).trim();
    return result === "true";
  } catch {
    return false;
  }
}

async function getNumstat(root: string) {
  const maps = new Map<string, { additions: number; deletions: number; binary?: boolean }>();
  const outputs = await Promise.allSettled([
    runGit(root, ["diff", "--numstat"], 12000),
    runGit(root, ["diff", "--cached", "--numstat"], 12000)
  ]);

  for (const output of outputs) {
    if (output.status !== "fulfilled") continue;
    for (const line of output.value.split(/\r?\n/).filter(Boolean)) {
      const parts = line.split("\t");
      if (parts.length < 3) continue;
      const [addsRaw, delsRaw, ...pathParts] = parts;
      const file = normalizePath(pathParts.join("\t"));
      const existing = maps.get(file) || { additions: 0, deletions: 0, binary: false };
      if (addsRaw === "-" || delsRaw === "-") {
        existing.binary = true;
      } else {
        existing.additions += Number(addsRaw) || 0;
        existing.deletions += Number(delsRaw) || 0;
      }
      maps.set(file, existing);
    }
  }

  return maps;
}

function countFileLines(filePath: string) {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return 0;
    const content = fs.readFileSync(filePath, "utf8");
    if (!content) return 0;
    return content.split(/\r?\n/).length;
  } catch {
    return 0;
  }
}

export class FileChangesService {
  async list(workspacePath?: string) {
    const root = safeProjectPath(workspacePath);

    if (!(await isGitRepo(root))) {
      return {
        ok: false,
        message: "A pasta do projeto não parece ser um repositório Git. O diff visual atual usa Git.",
        changes: [] as FileChange[]
      };
    }

    const [statusOutput, numstat] = await Promise.all([
      runGit(root, ["status", "--porcelain=v1"], 12000),
      getNumstat(root)
    ]);

    const changes: FileChange[] = [];

    for (const rawLine of statusOutput.split(/\r?\n/).filter(Boolean)) {
      const code = rawLine.slice(0, 2);
      let filePart = rawLine.slice(3).trim();
      let oldPath: string | undefined;

      if (filePart.includes(" -> ")) {
        const [oldFile, newFile] = filePart.split(" -> ");
        oldPath = normalizePath(oldFile);
        filePart = newFile;
      }

      const file = normalizePath(filePart);
      const status = statusFromPorcelain(code);
      const stat = numstat.get(file) || { additions: 0, deletions: 0, binary: false };

      let additions = stat.additions;
      let deletions = stat.deletions;
      if (status === "untracked" && additions === 0) {
        additions = countFileLines(ensureInside(root, file));
      }

      changes.push({ path: file, oldPath, status, additions, deletions, binary: stat.binary });
    }

    return {
      ok: true,
      message: changes.length ? `${changes.length} arquivo(s) alterado(s).` : "Nenhuma alteração detectada no Git.",
      changes
    };
  }

  async diff(workspacePath: string | undefined, file: string) {
    const root = safeProjectPath(workspacePath);
    const safeFile = normalizePath(file);
    ensureInside(root, safeFile);

    if (!(await isGitRepo(root))) {
      return { ok: false, message: "Projeto sem Git. Diff indisponível.", file: safeFile, diff: "" };
    }

    const statusOutput = await runGit(root, ["status", "--porcelain=v1", "--", safeFile], 12000);
    const isUntracked = statusOutput.split(/\r?\n/).some((line) => line.startsWith("??"));

    if (isUntracked) {
      const target = ensureInside(root, safeFile);
      const content = fs.existsSync(target) && fs.statSync(target).isFile() ? fs.readFileSync(target, "utf8") : "";
      const diff = [
        `--- /dev/null`,
        `+++ b/${safeFile}`,
        ...content.split(/\r?\n/).map((line) => `+${line}`)
      ].join("\n");
      return { ok: true, message: "Diff de arquivo novo gerado.", file: safeFile, diff };
    }

    const unstaged = await runGit(root, ["diff", "--", safeFile], 12000).catch(() => "");
    const staged = await runGit(root, ["diff", "--cached", "--", safeFile], 12000).catch(() => "");
    const diff = [staged, unstaged].filter(Boolean).join("\n");

    return {
      ok: true,
      message: diff ? "Diff carregado." : "Nenhum diff disponível para este arquivo.",
      file: safeFile,
      diff: diff || ""
    };
  }

  async open(workspacePath: string | undefined, file: string) {
    const root = safeProjectPath(workspacePath);
    const target = ensureInside(root, normalizePath(file));
    const error = await shell.openPath(target);
    if (error) return { ok: false, message: error };
    return { ok: true, message: "Arquivo aberto." };
  }

  async undo(workspacePath: string | undefined, file: string) {
    const root = safeProjectPath(workspacePath);
    const safeFile = normalizePath(file);
    const target = ensureInside(root, safeFile);

    if (!(await isGitRepo(root))) {
      return { ok: false, message: "Projeto sem Git. Não foi possível desfazer automaticamente." };
    }

    const statusOutput = await runGit(root, ["status", "--porcelain=v1", "--", safeFile], 12000);
    const isUntracked = statusOutput.split(/\r?\n/).some((line) => line.startsWith("??"));

    if (isUntracked) {
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        fs.rmSync(target, { force: true });
        return { ok: true, message: `Arquivo novo removido: ${safeFile}` };
      }
      return { ok: false, message: "Arquivo novo não encontrado ou não é arquivo regular." };
    }

    try {
      await runGit(root, ["restore", "--staged", "--worktree", "--", safeFile], 12000);
      return { ok: true, message: `Alterações desfeitas: ${safeFile}` };
    } catch {
      await runGit(root, ["checkout", "--", safeFile], 12000);
      return { ok: true, message: `Alterações desfeitas: ${safeFile}` };
    }
  }
}
