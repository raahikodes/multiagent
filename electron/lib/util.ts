import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const execFileAsync = promisify(execFile);

export const HOME = homedir();

export function augmentedPath(): string {
  const extras = [
    path.join(HOME, ".local/bin"),
    path.join(HOME, ".opencode/bin"),
    path.join(HOME, ".npm-global/bin"),
    path.join(HOME, ".bun/bin"),
    path.join(HOME, ".cargo/bin"),
    path.join(HOME, ".gemini/bin"),
    path.join(HOME, ".cursor/bin"),
    path.join(HOME, ".aider/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const current = process.env.PATH || "";
  return [...extras, current].filter(Boolean).join(":");
}

export function findExecutable(name: string, override?: string): string | null {
  const candidates = override
    ? [override.replace(/^~(?=$|\/)/, HOME)]
    : name.split(",").map((s) => s.trim()).filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.startsWith("/") || candidate.startsWith(".")) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    for (const dir of augmentedPath().split(":")) {
      const full = path.join(dir, candidate);
      if (existsSync(full)) {
        try {
          readFileSync(full);
        } catch {
          /* ignore */
        }
        return full;
      }
    }
  }
  return null;
}

export async function runCmd(
  bin: string,
  args: string[],
  opts: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: opts.timeout ?? 8000,
      cwd: opts.cwd,
      maxBuffer: 24 * 1024 * 1024,
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "production", PATH: augmentedPath(), ...opts.env } as NodeJS.ProcessEnv,
    });
    return { stdout: String(stdout), stderr: String(stderr), code: 0 };
  } catch (err: any) {
    return {
      stdout: String(err?.stdout ?? ""),
      stderr: String(err?.stderr ?? err?.message ?? ""),
      code: typeof err?.code === "number" ? err.code : 1,
    };
  }
}

export function expandHome(p: string): string {
  return p.replace(/^~(?=$|\/)/, HOME);
}

export function exists(p: string | null | undefined): boolean {
  if (!p) return false;
  try {
    return existsSync(expandHome(p));
  } catch {
    return false;
  }
}

export function readJson<T = unknown>(p: string): T | null {
  try {
    return JSON.parse(readFileSync(expandHome(p), "utf8")) as T;
  } catch {
    return null;
  }
}

export function readText(p: string): string | null {
  try {
    return readFileSync(expandHome(p), "utf8");
  } catch {
    return null;
  }
}

export function spawnDetachedCollect(
  bin: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "production", PATH: augmentedPath(), ...opts.env } as NodeJS.ProcessEnv,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (e) => resolve({ stdout, stderr: String(e), code: 1 }));
    child.on("close", (code) => resolve({ stdout, stderr, code: code ?? 0 }));
  });
}

/** Run a read-only SQL query against a sqlite database. Uses node:sqlite when available, otherwise the sqlite3 CLI. */
export function querySqlite<T = Record<string, any>>(dbPath: string, sql: string): T[] {
  const db = expandHome(dbPath);
  if (!existsSync(db)) return [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
    const conn = new DatabaseSync(db, { readOnly: true });
    try {
      const stmt = conn.prepare(sql);
      return stmt.all() as T[];
    } finally {
      conn.close();
    }
  } catch {
    // fall through to CLI
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
    const out = execFileSync("sqlite3", ["-readonly", "-json", db, sql], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15000,
    });
    if (!out.trim()) return [];
    return JSON.parse(out) as T[];
  } catch {
    return [];
  }
}

export function firstLine(s: string): string {
  return s.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
}
