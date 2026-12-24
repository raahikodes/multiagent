import { app, BrowserWindow } from "electron";
import { spawn, ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { augmentedPath, expandHome } from "./util";

let zshIntegrationDir: string | null = null;

/** Create an isolated ZDOTDIR that loads the user's ~/.zshrc and applies MultiAgent's prompt style. */
function ensureZshIntegration(): string {
  if (zshIntegrationDir) return zshIntegrationDir;
  const dir = path.join(app.getPath("userData"), "shell-integration");
  mkdirSync(dir, { recursive: true });
  const rc = [
    '[[ -f "$HOME/.zshrc" ]] && source "$HOME/.zshrc"',
    "setopt PROMPT_SUBST",
    "PROMPT='%F{79}%~%f %F{245}($(git branch --show-current 2>/dev/null)$(git status --porcelain 2>/dev/null | grep -q . && echo \"*\"))%f $ '",
    "RPROMPT=''",
    "",
  ].join("\n");
  writeFileSync(path.join(dir, ".zshrc"), rc, "utf8");
  zshIntegrationDir = dir;
  return dir;
}

/**
 * Terminal manager backed by node-pty when available (native pty), with a graceful
 * child_process fallback so the app still works on machines where the native module
 * cannot load.
 */
interface PtyLike {
  pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(cb: (data: string) => void): void;
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): void;
}

interface TerminalSession {
  id: string;
  title: string;
  kind: "shell" | "agent";
  providerId?: string;
  cwd: string;
  cols: number;
  rows: number;
  proc: PtyLike | ChildProcess;
  isPty: boolean;
  pid: number | null;
  shell: string;
  startedAt: number;
}

const sessions = new Map<string, TerminalSession>();

function loadPty(): any | null {
  const candidates = ["@lydell/node-pty", "node-pty"];
  for (const name of candidates) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(name);
      if (mod?.spawn) return mod;
    } catch {
      /* try next */
    }
  }
  return null;
}

function shellInfo(): { shell: string; args: string[] } {
  const shell = process.env.SHELL || (process.platform === "win32" ? "powershell.exe" : "/bin/zsh");
  if (process.platform === "win32") return { shell, args: [] };
  return { shell, args: ["-l"] };
}

export function createTerminal(opts: {
  id: string;
  title: string;
  kind?: "shell" | "agent";
  providerId?: string;
  cwd: string;
  cols?: number;
  rows?: number;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  win: BrowserWindow;
}): { id: string; isPty: boolean; pid: number | null } {
  const cwd = opts.cwd && opts.cwd.trim() ? expandHome(opts.cwd) : homedir();
  const cols = opts.cols || 100;
  const rows = opts.rows || 30;
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    NODE_ENV: process.env.NODE_ENV ?? "production",
    PATH: augmentedPath(),
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    ...(opts.env ?? {}),
  };

  // Style interactive zsh shells (MultiAgent managed prompt) while preserving the user's ~/.zshrc.
  if (opts.kind === "shell" && process.platform !== "win32" && process.env.SHELL && process.env.SHELL.endsWith("zsh")) {
    try {
      env.ZDOTDIR = ensureZshIntegration();
    } catch {
      /* fall back to user's normal zsh config */
    }
  }

  const pty = loadPty();
  let proc: PtyLike | ChildProcess;
  let isPty = false;
  let shellUsed: string;

  if (pty) {
    const { shell, args } = shellInfo();
    const file = opts.command || shell;
    shellUsed = file;
    const fileArgs = opts.command ? (opts.args ?? []) : args;
    proc = pty.spawn(file, fileArgs, {
      name: "xterm-256color",
      cols,
      rows,
      cwd,
      env,
    }) as PtyLike;
    isPty = true;
  } else {
    const { shell, args } = shellInfo();
    const file = opts.command || shell;
    shellUsed = file;
    const fileArgs = opts.command ? (opts.args ?? []) : args;
    const child: ChildProcess = spawn(file, fileArgs, {
      cwd,
      env: env as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    proc = child;
    child.stdout?.on("data", (d: Buffer) => {
      opts.win.webContents.send("terminal:data", { id: opts.id, data: d.toString("utf8") });
    });
    child.stderr?.on("data", (d: Buffer) => {
      opts.win.webContents.send("terminal:data", { id: opts.id, data: d.toString("utf8") });
    });
    child.on("exit", (code) => {
      opts.win.webContents.send("terminal:exit", { id: opts.id, code: code ?? 0 });
      sessions.delete(opts.id);
    });
  }

  if (isPty) {
    (proc as PtyLike).onData((data) => {
      if (!opts.win.isDestroyed()) opts.win.webContents.send("terminal:data", { id: opts.id, data });
    });
    (proc as PtyLike).onExit(({ exitCode }) => {
      if (!opts.win.isDestroyed()) opts.win.webContents.send("terminal:exit", { id: opts.id, code: exitCode });
      sessions.delete(opts.id);
    });
  }

  const session: TerminalSession = {
    id: opts.id,
    title: opts.title,
    kind: opts.kind || "shell",
    providerId: opts.providerId,
    cwd,
    cols,
    rows,
    proc,
    isPty,
    pid: (proc as any).pid ?? null,
    shell: shellUsed,
    startedAt: Date.now(),
  };
  sessions.set(opts.id, session);
  return { id: opts.id, isPty, pid: (proc as any).pid ?? null };
}

export function writeTerminal(id: string, data: string): void {
  const s = sessions.get(id);
  if (!s) return;
  try {
    if (s.isPty) (s.proc as PtyLike).write(data);
    else (s.proc as ChildProcess).stdin?.write(data);
  } catch {
    /* ignore */
  }
}

export function resizeTerminal(id: string, cols: number, rows: number): void {
  const s = sessions.get(id);
  if (!s) return;
  s.cols = cols;
  s.rows = rows;
  try {
    if (s.isPty) (s.proc as PtyLike).resize(cols, rows);
  } catch {
    /* ignore */
  }
}

export function killTerminal(id: string): void {
  const s = sessions.get(id);
  if (!s) return;
  try {
    if (s.isPty) (s.proc as PtyLike).kill();
    else (s.proc as ChildProcess).kill("SIGTERM");
  } catch {
    /* ignore */
  }
  sessions.delete(id);
}

export function killAllTerminals(): void {
  for (const id of [...sessions.keys()]) killTerminal(id);
}

export function listTerminals() {
  return [...sessions.values()].map((s) => ({ id: s.id, title: s.title, kind: s.kind, providerId: s.providerId, cwd: s.cwd, pid: s.pid, shell: s.shell, startedAt: s.startedAt }));
}
