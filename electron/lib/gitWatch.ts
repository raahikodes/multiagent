import { existsSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { expandHome } from "./util";

/**
 * Filesystem watcher for the active repository.
 * Watches the work tree and the git metadata directory, debounces bursts of events and
 * notifies the renderer so it can refresh git state without polling.
 */

const IGNORE_SEGMENTS = [
  "node_modules",
  ".next",
  "out",
  "dist-electron",
  "release",
  ".turbo",
  ".parcel-cache",
  "coverage",
  ".cache",
];

function isRelevant(rel: string | null): boolean {
  if (!rel) return true;
  const normalized = rel.split(path.sep).join("/");
  if (!normalized) return true;
  const base = normalized.split("/").pop() || "";
  if (base === ".DS_Store" || base.endsWith(".swp") || base.endsWith("~")) return false;
  // Routine changes inside .git that never affect status/branch/history.
  if (normalized === ".git/index.lock" || normalized.startsWith(".git/objects") || normalized.startsWith(".git/logs")) return false;
  if (normalized.startsWith(".git/") && base.endsWith(".lock")) return false;
  for (const seg of IGNORE_SEGMENTS) {
    if (normalized === seg || normalized.startsWith(`${seg}/`) || normalized.includes(`/${seg}/`) || normalized.endsWith(`/${seg}`)) return false;
  }
  return true;
}

let activeDir: string | null = null;
let watchers: FSWatcher[] = [];
let timer: NodeJS.Timeout | null = null;
let notify: ((dir: string) => void) | null = null;
let lastNotify = 0;

function resolveGitDir(root: string): string {
  const candidate = path.join(root, ".git");
  if (!existsSync(candidate)) return "";
  try {
    // Linked worktrees / submodules: `.git` is a file containing `gitdir: <path>`.
    if (statSync(candidate).isFile()) {
      const text = readFileSync(candidate, "utf8");
      const m = text.match(/^gitdir:\s*(.+)\s*$/m);
      if (!m) return "";
      const resolved = path.resolve(root, m[1].trim());
      return existsSync(resolved) ? resolved : "";
    }
  } catch {
    return "";
  }
  return candidate;
}

function addWatcher(target: string, recursive: boolean) {
  const onChange = (_event: string, filename: string | Buffer | null) => {
    const rel = filename ? String(filename) : null;
    if (!isRelevant(rel)) return;
    scheduleNotify();
  };
  try {
    const w = watch(target, { recursive, persistent: false }, onChange);
    w.on("error", () => {
      /* watch errors are non-fatal; focus/refresh still works */
    });
    watchers.push(w);
  } catch {
    /* recursive watch may be unsupported on some platforms — fall back to non-recursive */
    if (recursive) {
      try {
        const w = watch(target, { recursive: false, persistent: false }, onChange);
        w.on("error", () => {});
        watchers.push(w);
      } catch {
        /* ignore */
      }
    }
  }
}

function scheduleNotify() {
  if (timer) clearTimeout(timer);
  const dir = activeDir;
  const cb = notify;
  if (!dir || !cb) return;
  timer = setTimeout(
    () => {
      timer = null;
      if (!activeDir || activeDir !== dir || !notify) return;
      const now = Date.now();
      // Coalesce watcher bursts, but never starve updates for more than 1s.
      if (now - lastNotify < 80) {
        scheduleNotify();
        return;
      }
      lastNotify = now;
      cb(dir);
    },
    280,
  );
}

/** Replace the current watcher with one for `directoryInput`. */
export function watchGitRepository(directoryInput: string, onChange: (dir: string) => void): { dir: string | null; error?: string } {
  stopGitWatcher();
  const dir = path.resolve(expandHome(directoryInput || ""));
  if (!dir || !existsSync(dir)) return { dir: null, error: "Directory does not exist" };
  activeDir = dir;
  notify = onChange;
  addWatcher(dir, true);
  const gitDir = resolveGitDir(dir);
  if (gitDir) addWatcher(gitDir, true);
  return { dir };
}

/** Stop and release every watcher. */
export function stopGitWatcher(): void {
  for (const w of watchers) {
    try {
      w.close();
    } catch {
      /* ignore */
    }
  }
  watchers = [];
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  activeDir = null;
  notify = null;
}

export function watchedGitDirectory(): string | null {
  return activeDir;
}

/** Read-only helper used by tests to ensure the git data directory name is resolved correctly. */
export function gitDirFor(root: string): string {
  return resolveGitDir(root);
}
