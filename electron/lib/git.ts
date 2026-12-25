import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  DiffFile,
  DiffLine,
  DiffResult,
  GitBranch,
  GitBranchesResult,
  GitCommit,
  GitCommitDetails,
  GitDiffOptions,
  GitFileChange,
  GitHistoryResult,
  GitIncomingOutgoing,
  GitOperationResult,
  GitRemote,
  GitStash,
  GitState,
  GitTag,
} from "../../src/shared/types";
import { expandHome } from "./util";

/* ------------------------------------------------------------------------- */
/* Process helpers — never use a shell, always pass argv arrays.             */
/* ------------------------------------------------------------------------- */

const GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  // Prevent read-only commands (status/diff) from refreshing .git/index and triggering our watcher loop.
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: process.platform === "darwin" ? "/usr/bin/true" : "true",
  LC_ALL: "C",
  LANG: "C",
};

export interface GitExecResult {
  ok: boolean;
  out: string;
  err: string;
  code: number | null;
  notFound?: boolean;
  timedOut?: boolean;
}

const MAX_BUFFER = 64 * 1024 * 1024;

function execGit(dir: string, args: string[], timeout = 20000): Promise<GitExecResult> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", dir, "-c", "core.quotepath=false", "-c", "color.ui=false", ...args],
      { encoding: "utf8", maxBuffer: MAX_BUFFER, timeout, env: GIT_ENV, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, out: String(stdout ?? ""), err: String(stderr ?? ""), code: 0 });
          return;
        }
        const e = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean; signal?: string };
        const code = typeof e.code === "number" ? e.code : null;
        resolve({
          ok: false,
          out: String(stdout ?? ""),
          err: String(stderr ?? "") || e.message,
          code,
          notFound: e.code === "ENOENT",
          timedOut: Boolean(e.killed || e.signal === "SIGTERM"),
        });
      },
    );
  });
}

function cleanOutput(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => !/^hint: /.test(l))
    .join("\n")
    .trim();
}

/** Turn raw git failures into human-friendly, non-leaky messages. */
function friendlyGitError(res: GitExecResult, fallback: string): string {
  if (res.notFound) return "Git is not installed or not available on PATH.";
  if (res.timedOut) return "The git operation timed out.";
  const raw = cleanOutput(res.err || res.out);
  const lower = raw.toLowerCase();
  if (
    lower.includes("authentication failed") ||
    lower.includes("could not read username") ||
    lower.includes("could not read password") ||
    lower.includes("permission denied (publickey)") ||
    lower.includes("terminal prompts disabled") ||
    lower.includes("invalid username or password") ||
    lower.includes("access denied") ||
    lower.includes("repository not found")
  ) {
    return `Authentication or access failed for the remote. Check your git credentials or SSH keys.${raw ? `\n${raw.split("\n").slice(-3).join("\n")}` : ""}`;
  }
  if (
    lower.includes("could not resolve host") ||
    lower.includes("network is unreachable") ||
    lower.includes("failed to connect") ||
    lower.includes("timed out") ||
    lower.includes("unable to access") ||
    lower.includes("could not read from remote repository")
  ) {
    return `Network or remote error. Check your connection and remote URL.${raw ? `\n${raw.split("\n").slice(-3).join("\n")}` : ""}`;
  }
  if (lower.includes("no such remote") || lower.includes("does not appear to be a git repository")) {
    return raw;
  }
  return raw || fallback;
}

function ok(message?: string, output?: string): GitOperationResult {
  return { ok: true, message, output };
}

function fail(error: string, output?: string): GitOperationResult {
  return { ok: false, error, output };
}

function failFrom(res: GitExecResult, fallback: string): GitOperationResult {
  return { ok: false, error: friendlyGitError(res, fallback), output: cleanOutput(res.out || res.err) };
}

/* ------------------------------------------------------------------------- */
/* Validation — keep all user input constrained before it reaches git argv.   */
/* ------------------------------------------------------------------------- */

const NUL = "\u0000";

/** A repo-relative path: non-empty, no NULs, not absolute, no traversal. */
export function isSafeRepoPath(p: string): boolean {
  if (typeof p !== "string" || !p || p.includes(NUL)) return false;
  if (p.startsWith("/") || p.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(p)) return false;
  const parts = p.split(/[\\/]+/);
  if (parts.some((part) => part === "..")) return false;
  return true;
}

function safePaths(paths: string[] | undefined): string[] {
  const list = (paths ?? []).filter((p) => typeof p === "string" && p.length > 0);
  for (const p of list) {
    if (!isSafeRepoPath(p)) throw new Error(`Invalid path: ${p}`);
  }
  return list;
}

async function validateBranchName(dir: string, name: string): Promise<string | null> {
  const value = (name ?? "").trim();
  if (!value) return "Branch name is required";
  if (value.startsWith("-") || value.includes(NUL) || /\s/.test(value)) return "Invalid branch name";
  if (value.length > 200) return "Branch name is too long";
  const res = await execGit(dir, ["check-ref-format", "--branch", value]);
  if (!res.ok) return `Invalid branch name: ${value}`;
  return null;
}

function validRef(ref: string): boolean {
  return /^(stash@\{\d+\}|[0-9a-fA-F]{4,40}|[A-Za-z0-9._\-/]+)$/.test(ref) && !ref.startsWith("-");
}

function validHash(hash: string): boolean {
  return /^[0-9a-fA-F]{4,40}$/.test(hash);
}

/* ------------------------------------------------------------------------- */
/* Repository inspection                                                      */
/* ------------------------------------------------------------------------- */

function emptyState(error?: string): GitState {
  return {
    isRepo: false,
    repoRoot: "",
    repoName: "",
    branch: "",
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    dirty: false,
    staged: [],
    unstaged: [],
    conflicts: [],
    additions: 0,
    deletions: 0,
    hasHead: false,
    operation: null,
    remotes: 0,
    error,
  };
}

function mapStatus(code: string, untracked = false): string {
  if (untracked) return "U";
  switch (code) {
    case "A":
      return "A";
    case "M":
    case "T":
      return "M";
    case "D":
      return "D";
    case "R":
      return "R";
    case "C":
      return "C";
    case "U":
      return "U";
    default:
      return code.trim() || "M";
  }
}

interface PorcelainEntry {
  x: string;
  y: string;
  path: string;
  origPath?: string;
}

/** Parse `git status --porcelain=v1 -z --untracked-files=all`. */
export function parsePorcelainZ(output: string): PorcelainEntry[] {
  const entries: PorcelainEntry[] = [];
  const tokens = output.split(NUL);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token || token.length < 4) continue;
    const x = token[0];
    const y = token[1];
    const p = token.slice(3);
    let origPath: string | undefined;
    // Renames/copies carry the original path in the next NUL token.
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      origPath = tokens[i + 1] || undefined;
      i++;
    }
    entries.push({ x, y, path: p, origPath });
  }
  return entries;
}

function isConflictCode(x: string, y: string): boolean {
  if (x === "U" || y === "U") return true;
  if (x === "A" && y === "A") return true;
  if (x === "D" && y === "D") return true;
  return false;
}

async function currentBranch(dir: string): Promise<{ branch: string; detached: boolean; hasHead: boolean }> {
  const head = await execGit(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  const hasHead = head.ok;
  const sym = await execGit(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (sym.ok && sym.out.trim()) return { branch: sym.out.trim(), detached: false, hasHead };
  if (hasHead) {
    const short = await execGit(dir, ["rev-parse", "--short", "HEAD"]);
    return { branch: short.out.trim() || "HEAD", detached: true, hasHead };
  }
  return { branch: "", detached: false, hasHead };
}

async function operationState(dir: string): Promise<string | null> {
  const gitPath = async (name: string) => {
    const res = await execGit(dir, ["rev-parse", "--git-path", name]);
    return res.ok ? path.resolve(dir, res.out.trim()) : "";
  };
  const checks: [string, string][] = [
    ["merge", "MERGE_HEAD"],
    ["rebase", "rebase-merge"],
    ["rebase", "rebase-apply"],
    ["cherry-pick", "CHERRY_PICK_HEAD"],
    ["revert", "REVERT_HEAD"],
    ["bisect", "BISECT_LOG"],
  ];
  for (const [label, file] of checks) {
    const p = await gitPath(file);
    if (p && existsSync(p)) return label;
  }
  return null;
}

/** Resolve the repository root; returns null when directory is not a work tree. */
export async function resolveRepoRoot(directoryInput: string): Promise<{ root: string } | { error: string }> {
  const dir = expandHome(directoryInput || "");
  if (!dir || !existsSync(dir)) return { error: "Directory does not exist" };
  try {
    if (!statSync(dir).isDirectory()) return { error: "Path is not a directory" };
  } catch {
    return { error: "Directory is not readable" };
  }
  const inside = await execGit(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok) {
    if (inside.notFound) return { error: "Git is not installed or not available on PATH." };
    return { error: "" };
  }
  if (inside.out.trim() !== "true") return { error: "" };
  const top = await execGit(dir, ["rev-parse", "--show-toplevel"]);
  return { root: top.ok && top.out.trim() ? top.out.trim() : dir };
}

export async function getGitState(directoryInput: string): Promise<GitState> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return emptyState(resolved.error || undefined);
  const root = resolved.root;
  const repoName = path.basename(root);

  const [{ branch, detached, hasHead }, op, remotesRes] = await Promise.all([
    currentBranch(root),
    operationState(root),
    execGit(root, ["remote"]),
  ]);

  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  if (hasHead) {
    const up = await execGit(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    if (up.ok && up.out.trim() && up.out.trim() !== "@{u}") {
      upstream = up.out.trim();
      const counts = await execGit(root, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]);
      if (counts.ok) {
        const [b, a] = counts.out.trim().split(/\s+/).map(Number);
        behind = Number.isFinite(b) ? b : 0;
        ahead = Number.isFinite(a) ? a : 0;
      }
    }
  }

  const staged: GitFileChange[] = [];
  const unstaged: GitFileChange[] = [];
  const conflicts: GitFileChange[] = [];
  const st = await execGit(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--renames"]);
  if (st.ok) {
    for (const e of parsePorcelainZ(st.out)) {
      if (e.x === "!" && e.y === "!") continue;
      if (e.x === "?" && e.y === "?") {
        unstaged.push({ path: e.path, status: "U" });
        continue;
      }
      if (isConflictCode(e.x, e.y)) {
        conflicts.push({ path: e.path, status: "C" });
        continue;
      }
      if (e.x !== " " && e.x !== "?") staged.push({ path: e.path, origPath: e.origPath, status: mapStatus(e.x) });
      if (e.y !== " " && e.y !== "?") unstaged.push({ path: e.path, origPath: e.origPath, status: mapStatus(e.y) });
    }
  }

  // Lightweight totals (tracked changes only; avoids parsing full diffs on every refresh).
  let additions = 0;
  let deletions = 0;
  if (hasHead && (staged.length > 0 || unstaged.length > 0)) {
    const stat = await execGit(root, ["diff", "--numstat", "HEAD"]);
    if (stat.ok) {
      for (const line of stat.out.split("\n")) {
        const m = line.match(/^(\d+|-)\t(\d+|-)\t/);
        if (!m) continue;
        if (m[1] !== "-") additions += Number(m[1]);
        if (m[2] !== "-") deletions += Number(m[2]);
      }
    }
  }

  const remotes = remotesRes.ok ? remotesRes.out.split("\n").filter((l) => l.trim()).length : 0;

  return {
    isRepo: true,
    repoRoot: root,
    repoName,
    branch,
    detached,
    upstream,
    ahead,
    behind,
    dirty: staged.length + unstaged.length + conflicts.length > 0,
    staged,
    unstaged,
    conflicts,
    additions,
    deletions,
    hasHead,
    operation: op,
    remotes,
  };
}

/* ------------------------------------------------------------------------- */
/* Diff parsing & diff modes                                                  */
/* ------------------------------------------------------------------------- */

const MAX_DIFF_LINES_PER_FILE = 6000;
const MAX_UNTRACKED_BYTES = 1024 * 1024;

function stripDiffPrefix(raw: string): string {
  const p = raw.replace(/\r$/, "");
  if (p === "/dev/null") return p;
  return p.replace(/^[ab]\//, "");
}

/** Parse a unified git diff (works for `git diff`, `git show`). */
export function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  let hunkIndex = 0;
  let newFileMode = false;
  let deletedFileMode = false;
  let renameFrom = false;
  let copyFrom = false;
  let binary = false;

  const finalize = () => {
    if (!current) return;
    if (!current.path) {
      if (current.oldPath && deletedFileMode) current.path = current.oldPath;
      else return;
    }
    if (binary) {
      current.binary = true;
      current.lines = [{ type: "meta", text: "Binary file — not shown." }];
    }
    if (deletedFileMode) current.status = "D";
    else if (newFileMode) current.status = "A";
    else if (renameFrom) current.status = "R";
    else if (copyFrom) current.status = "C";
    else current.status = current.status || "M";
    files.push(current);
    current = null;
  };

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      finalize();
      current = { path: "", oldPath: undefined, additions: 0, deletions: 0, lines: [], status: "M" };
      hunkIndex = 0;
      newFileMode = false;
      deletedFileMode = false;
      renameFrom = false;
      copyFrom = false;
      binary = false;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("new file mode")) {
      newFileMode = true;
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      deletedFileMode = true;
      continue;
    }
    if (line.startsWith("rename from ")) {
      renameFrom = true;
      current.oldPath = line.slice("rename from ".length).replace(/\r$/, "");
      continue;
    }
    if (line.startsWith("rename to ")) {
      current.path = line.slice("rename to ".length).replace(/\r$/, "");
      continue;
    }
    if (line.startsWith("copy from ")) {
      copyFrom = true;
      current.oldPath = line.slice("copy from ".length).replace(/\r$/, "");
      continue;
    }
    if (line.startsWith("copy to ")) {
      current.path = line.slice("copy to ".length).replace(/\r$/, "");
      continue;
    }
    if (line.startsWith("Binary files ")) {
      binary = true;
      continue;
    }
    if (line.startsWith("--- ")) {
      const p = stripDiffPrefix(line.slice(4));
      if (p !== "/dev/null") {
        current.oldPath = p;
        if (!current.path && deletedFileMode) current.path = p;
      }
      continue;
    }
    if (line.startsWith("+++ ")) {
      const p = stripDiffPrefix(line.slice(4));
      if (p !== "/dev/null") current.path = p;
      else if (current.oldPath && !current.path) current.path = current.oldPath;
      continue;
    }
    if (
      line.startsWith("index ") ||
      line.startsWith("old mode") ||
      line.startsWith("new mode") ||
      line.startsWith("similarity index") ||
      line.startsWith("dissimilarity index") ||
      line.startsWith("GIT binary patch")
    ) {
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[3]);
      hunkIndex++;
      if (current.lines.length < MAX_DIFF_LINES_PER_FILE) {
        current.lines.push({ type: "hunk", text: line, hunk: hunkIndex });
      } else {
        current.truncated = true;
      }
      continue;
    }
    if (line.startsWith("\\ No newline")) continue;
    if (line.startsWith("+")) {
      current.additions++;
      if (current.lines.length < MAX_DIFF_LINES_PER_FILE) current.lines.push({ type: "add", text: line.slice(1), newNo: newLine++, hunk: hunkIndex });
      else {
        current.truncated = true;
        newLine++;
      }
    } else if (line.startsWith("-")) {
      current.deletions++;
      if (current.lines.length < MAX_DIFF_LINES_PER_FILE) current.lines.push({ type: "del", text: line.slice(1), oldNo: oldLine++, hunk: hunkIndex });
      else {
        current.truncated = true;
        oldLine++;
      }
    } else if (line.startsWith(" ")) {
      if (current.lines.length < MAX_DIFF_LINES_PER_FILE) current.lines.push({ type: "ctx", text: line.slice(1), oldNo: oldLine++, newNo: newLine++, hunk: hunkIndex });
      else {
        current.truncated = true;
        oldLine++;
        newLine++;
      }
    }
  }
  finalize();
  return files;
}

function untrackedDiffFile(dir: string, rel: string): DiffFile | null {
  const abs = path.resolve(dir, rel);
  if (!abs.startsWith(path.resolve(dir) + path.sep)) return null;
  let st: import("node:fs").Stats;
  try {
    st = statSync(abs);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  if (st.size > MAX_UNTRACKED_BYTES) {
    return {
      path: rel,
      additions: 0,
      deletions: 0,
      lines: [{ type: "meta", text: `File is too large to preview (${Math.round(st.size / 1024)} KB).` }],
      untracked: true,
      status: "U",
      binary: true,
    };
  }
  let buf: Buffer;
  try {
    buf = readFileSync(abs);
  } catch {
    return null;
  }
  const binary = buf.subarray(0, 8000).includes(0);
  if (binary) {
    return { path: rel, additions: 0, deletions: 0, lines: [{ type: "meta", text: "Binary file — not shown." }], untracked: true, status: "U", binary: true };
  }
  const contentLines = buf.toString("utf8").split("\n");
  if (contentLines.length && contentLines[contentLines.length - 1] === "") contentLines.pop();
  const additions = contentLines.length;
  const shown = contentLines.slice(0, MAX_DIFF_LINES_PER_FILE);
  const lines: DiffLine[] = [{ type: "hunk", text: `@@ -0,0 +1,${contentLines.length} @@ (new file)`, hunk: 1 }];
  shown.forEach((l, idx) => lines.push({ type: "add", text: l.replace(/\r$/, ""), newNo: idx + 1, hunk: 1 }));
  return {
    path: rel,
    additions,
    deletions: 0,
    lines,
    untracked: true,
    status: "U",
    truncated: shown.length < contentLines.length || undefined,
  };
}

async function listUntracked(dir: string, pathFilter?: string): Promise<string[]> {
  const args = pathFilter
    ? ["ls-files", "--others", "--exclude-standard", "-z", "--", pathFilter]
    : ["ls-files", "--others", "--exclude-standard", "-z"];
  const res = await execGit(dir, args);
  if (!res.ok) return [];
  return res.out.split(NUL).filter(Boolean);
}

/**
 * Read a diff from the active repository.
 *  - working  : HEAD → working tree (staged + unstaged + untracked)
 *  - unstaged : index → working tree (plus untracked files)
 *  - staged   : HEAD → index
 *  - commit   : a single commit's patch
 */
export async function getGitDiff(directoryInput: string, options: GitDiffOptions = {}): Promise<DiffResult> {
  const empty: DiffResult = { files: [], additions: 0, deletions: 0, isRepo: false, mode: options.mode || "working" };
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) {
    if (resolved.error) return { ...empty, error: resolved.error };
    return empty;
  }
  const root = resolved.root;
  const { branch, hasHead } = await currentBranch(root);
  const mode = options.mode || "working";
  const filterPath = options.path ? safePaths([options.path])[0] : undefined;
  const context = Math.min(Math.max(Number.isFinite(options.context) ? Number(options.context) : 3, 0), 12);

  let patchText = "";
  const collect = async (args: string[]) => {
    const res = await execGit(root, args);
    if (res.ok && res.out) patchText += (patchText && !patchText.endsWith("\n") ? "\n" : "") + res.out;
    return res;
  };

  if (mode === "commit") {
    const hash = (options.commit || "").trim();
    if (!validHash(hash)) return { ...empty, isRepo: true, error: "Invalid commit id" };
    const parentLine = await execGit(root, ["rev-list", "--parents", "-n", "1", hash]);
    const parents = parentLine.ok ? parentLine.out.trim().split(/\s+/).slice(1) : [];
    if (parents.length > 1) {
      // Merge commit: show what the merge introduced relative to its first parent.
      await collect(["diff", parents[0], hash, "--no-color", "--no-ext-diff", "--find-renames", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
    } else {
      await collect(["show", "--format=", "--patch", "--find-renames", "--no-color", "--no-ext-diff", `-U${context}`, hash, "--", ...(filterPath ? [filterPath] : [])]);
    }
  } else if (mode === "staged") {
    await collect(["diff", "--cached", "--no-color", "--no-ext-diff", "--find-renames", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
  } else if (mode === "unstaged") {
    await collect(["diff", "--no-color", "--no-ext-diff", "--find-renames", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
  } else {
    if (hasHead) {
      await collect(["diff", "HEAD", "--no-color", "--no-ext-diff", "--find-renames", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
    } else {
      await collect(["diff", "--cached", "--no-color", "--no-ext-diff", "--find-renames", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
      await collect(["diff", "--no-color", "--no-ext-diff", `-U${context}`, "--", ...(filterPath ? [filterPath] : [])]);
    }
  }

  const byPath = new Map<string, DiffFile>();
  for (const f of parseUnifiedDiff(patchText)) {
    if (!f.path) continue;
    if (filterPath && f.path !== filterPath && f.oldPath !== filterPath) continue;
    const existing = byPath.get(f.path);
    if (existing) {
      existing.lines.push(...f.lines);
      existing.additions += f.additions;
      existing.deletions += f.deletions;
      existing.truncated = existing.truncated || f.truncated;
    } else {
      byPath.set(f.path, f);
    }
  }

  // Untracked files show up in working / unstaged modes.
  if (mode === "working" || mode === "unstaged") {
    if (filterPath && !byPath.has(filterPath)) {
      const untracked = await listUntracked(root, filterPath);
      if (untracked.includes(filterPath)) {
        const f = untrackedDiffFile(root, filterPath);
        if (f) byPath.set(f.path, f);
      }
    } else if (!filterPath) {
      const untracked = await listUntracked(root);
      for (const rel of untracked.slice(0, 400)) {
        if (byPath.has(rel)) continue;
        const f = untrackedDiffFile(root, rel);
        if (f) byPath.set(f.path, f);
      }
    }
  }

  const files = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  return { files, additions, deletions, isRepo: true, mode, branch: mode === "commit" ? undefined : branch };
}

/* ------------------------------------------------------------------------- */
/* Staging / unstaging / discarding / committing                              */
/* ------------------------------------------------------------------------- */

export async function stagePaths(directoryInput: string, paths: string[] = []): Promise<GitOperationResult> {
  let list: string[];
  try {
    list = safePaths(paths);
  } catch (err: any) {
    return fail(String(err?.message ?? err));
  }
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const args = list.length ? ["add", "-A", "--", ...list] : ["add", "-A"];
  const res = await execGit(resolved.root, args);
  return res.ok ? ok(list.length === 1 ? `Staged ${list[0]}` : "Staged changes") : failFrom(res, "git add failed");
}

export async function unstagePaths(directoryInput: string, paths: string[] = []): Promise<GitOperationResult> {
  let list: string[];
  try {
    list = safePaths(paths);
  } catch (err: any) {
    return fail(String(err?.message ?? err));
  }
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const { hasHead } = await currentBranch(root);
  const targets = list.length ? list : ["."];
  let res: GitExecResult;
  if (hasHead) {
    res = await execGit(root, ["restore", "--staged", "--", ...targets]);
    if (!res.ok) res = await execGit(root, ["reset", "-q", "HEAD", "--", ...targets]);
  } else {
    res = await execGit(root, ["rm", "-r", "--cached", "--ignore-unmatch", "-q", "--", ...targets]);
  }
  return res.ok ? ok(list.length === 1 ? `Unstaged ${list[0]}` : "Unstaged changes") : failFrom(res, "git unstage failed");
}

async function discardOne(root: string, rel: string, untracked?: boolean): Promise<string | null> {
  if (!isSafeRepoPath(rel)) return `${rel}: invalid path`;
  const target = path.resolve(root, rel);
  if (!target.startsWith(path.resolve(root) + path.sep)) return `${rel}: outside repository`;
  const tracked = (await execGit(root, ["ls-files", "--error-unmatch", "--", rel])).ok;
  if (untracked || !tracked) {
    try {
      if (existsSync(target)) unlinkSync(target);
      return null;
    } catch (err: any) {
      return `${rel}: ${err?.message ?? err}`;
    }
  }
  // Restore the working tree from the index: staged changes stay staged, unstaged edits are reverted.
  let res = await execGit(root, ["restore", "--worktree", "--", rel]);
  if (!res.ok) res = await execGit(root, ["checkout", "--", rel]);
  return res.ok ? null : `${rel}: ${cleanOutput(res.err || res.out || "restore failed")}`;
}

/** Discard working-tree changes for the given paths (never touches staged snapshots). */
export async function discardPaths(directoryInput: string, files: { path: string; untracked?: boolean }[]): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  if (!files.length) return ok("Nothing to discard");
  const errors: string[] = [];
  for (const f of files) {
    const err = await discardOne(root, f.path, f.untracked);
    if (err) errors.push(err);
  }
  return errors.length ? fail(errors.join("; ")) : ok(files.length === 1 ? `Discarded changes in ${files[0].path}` : `Discarded changes in ${files.length} files`);
}

/** Discard every working-tree change. Caller must confirm in the UI first. */
export async function discardAllChanges(directoryInput: string, includeUntracked = true): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const state = await getGitState(root);
  if (!state.isRepo) return fail(state.error || "Not a git repository");
  if (state.conflicts.length) {
    return fail("Resolve merge conflicts before discarding all changes.");
  }
  // Reset the index first (so staged-only additions become untracked and can be removed too).
  if (state.staged.length) {
    const unstage = await unstagePaths(root, []);
    if (!unstage.ok) return unstage;
  }
  const fresh = await getGitState(root);
  const files: { path: string; untracked?: boolean }[] = [];
  for (const u of fresh.unstaged) {
    if (u.status === "U") {
      if (includeUntracked) files.push({ path: u.path, untracked: true });
    } else files.push({ path: u.path, untracked: false });
  }
  if (!files.length) return ok("Working tree is already clean");
  const seen = new Set<string>();
  const unique = files.filter((f) => (seen.has(f.path) ? false : (seen.add(f.path), true)));
  return discardPaths(root, unique);
}

export async function commitChanges(
  directoryInput: string,
  message: string,
  opts: { stageAll?: boolean; amend?: boolean } = {},
): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const msg = (message ?? "").replace(/\u0000/g, "").trim();
  if (!msg) return fail("Commit message is required");
  if (msg.length > 20000) return fail("Commit message is too long");

  const state = await getGitState(root);
  if (state.conflicts.length) return fail("Resolve merge conflicts before committing.");
  if (opts.stageAll && state.unstaged.length) {
    const staged = await stagePaths(root, []);
    if (!staged.ok) return staged;
  } else if (!opts.amend && state.staged.length === 0 && !state.operation) {
    // In-progress operations (merge/rebase/cherry-pick) may legitimately produce an empty tree change.
    return fail(state.unstaged.length ? "No staged changes. Stage files first or choose Stage All & Commit." : "Nothing to commit — working tree is clean.");
  } else if (opts.amend && !state.hasHead) {
    return fail("There is no commit to amend yet.");
  }
  const args = ["commit", "-m", msg];
  if (opts.amend) args.push("--amend");
  const res = await execGit(root, args, 120000);
  if (res.ok) {
    const first = cleanOutput(res.out).split("\n").find((l) => l.trim());
    return ok(first?.trim() || "Committed", cleanOutput(res.out));
  }
  return failFrom(res, "git commit failed");
}

/**
 * Stage or unstage a single hunk of a file (partial staging).
 * `index` is the 1-based hunk number in the current diff for that file.
 */
export async function applyHunk(
  directoryInput: string,
  relPath: string,
  hunkIndex: number,
  mode: "stage" | "unstage",
): Promise<GitOperationResult> {
  if (!isSafeRepoPath(relPath)) return fail("Invalid file path");
  if (!Number.isInteger(hunkIndex) || hunkIndex < 1) return fail("Invalid hunk index");
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const { hasHead } = await currentBranch(root);
  const diffArgs = mode === "stage" ? ["diff", "-U3", "--", relPath] : ["diff", "--cached", "-U3", "--", relPath];
  const raw = await execGit(root, diffArgs);
  if (!raw.ok) return failFrom(raw, "Unable to read diff");
  if (!raw.out.trim()) return fail(mode === "stage" ? "No unstaged changes found for this file" : "No staged changes found for this file");

  // Split the single-file patch into its file header and hunks.
  const lines = raw.out.replace(/\r?\n+$/, "").split("\n");
  const header: string[] = [];
  const hunks: string[][] = [];
  let currentHunk: string[] | null = null;
  for (const line of lines) {
    if (line.startsWith("@@ ")) {
      currentHunk = [line];
      hunks.push(currentHunk);
    } else if (currentHunk) {
      currentHunk.push(line);
    } else {
      header.push(line);
    }
  }
  if (!header.some((l) => l.startsWith("diff --git"))) return fail("Unable to parse file diff");
  if (hunkIndex > hunks.length) return fail("Hunk no longer exists — refresh the diff");
  if (mode === "unstage" && !hasHead) {
    // No HEAD: cannot apply a partial reverse patch against an unborn branch reliably.
    return fail("Unstaging individual hunks requires an initial commit; unstage the whole file instead.");
  }
  const patch = `${header.join("\n")}\n${hunks[hunkIndex - 1].join("\n")}\n`;
  const tmp = mkdtempSync(path.join(tmpdir(), "multiagent-patch-"));
  const patchFile = path.join(tmp, "hunk.patch");
  try {
    writeFileSync(patchFile, patch, "utf8");
    const args = ["apply", "--cached", "--recount", "--whitespace=nowarn"];
    if (mode === "unstage") args.push("--reverse");
    args.push(patchFile);
    const res = await execGit(root, args);
    if (res.ok) return ok(mode === "stage" ? "Staged hunk" : "Unstaged hunk");
    return failFrom(res, "Partial staging failed");
  } finally {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/** Initialize a new Git repository in an existing non-git project folder. */
export async function initRepository(directoryInput: string): Promise<GitOperationResult> {
  const dir = expandHome(directoryInput || "");
  if (!dir || !existsSync(dir)) return fail("Directory does not exist");
  try {
    if (!statSync(dir).isDirectory()) return fail("Path is not a directory");
  } catch {
    return fail("Directory is not readable");
  }
  const existing = await resolveRepoRoot(dir);
  if (!("error" in existing)) return fail("This folder is already inside a Git repository.");
  const res = await execGit(dir, ["init"]);
  if (!res.ok) return failFrom(res, "git init failed");
  return ok("Initialized empty Git repository", cleanOutput(res.out));
}

/* ------------------------------------------------------------------------- */
/* Branches                                                                   */
/* ------------------------------------------------------------------------- */

function parseTrack(track: string): { ahead: number; behind: number; gone: boolean } {
  if (!track) return { ahead: 0, behind: 0, gone: false };
  if (/gone/i.test(track)) return { ahead: 0, behind: 0, gone: true };
  const ahead = Number(track.match(/ahead (\d+)/i)?.[1] ?? 0);
  const behind = Number(track.match(/behind (\d+)/i)?.[1] ?? 0);
  return { ahead, behind, gone: false };
}

export async function getBranches(directoryInput: string): Promise<GitBranchesResult> {
  const empty: GitBranchesResult = { current: "", detached: false, local: [], remote: [] };
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return { ...empty, error: resolved.error || undefined };
  const root = resolved.root;
  const { branch, detached } = await currentBranch(root);

  const format = "%(HEAD)\x1f%(refname:short)\x1f%(objectname:short)\x1f%(upstream:short)\x1f%(upstream:track)\x1f%(committerdate:iso-strict)\x1f%(subject)\x1f%(symref)";
  const [localRes, remoteRes] = await Promise.all([
    execGit(root, ["for-each-ref", `--format=${format}`, "refs/heads"]),
    execGit(root, ["for-each-ref", `--format=${format}`, "refs/remotes"]),
  ]);
  const parse = (out: string, isRemote: boolean): GitBranch[] => {
    const list: GitBranch[] = [];
    for (const line of out.split("\n")) {
      if (!line.trim()) continue;
      const [head, name, sha, upstream, track, date, subject, symref] = line.split("\x1f");
      if (!name) continue;
      if (symref || name.endsWith("/HEAD") || name === "HEAD") continue;
      const t = parseTrack(track || "");
      let remote: string | undefined;
      let displayName = name;
      if (isRemote) {
        const slash = name.indexOf("/");
        if (slash > 0) {
          remote = name.slice(0, slash);
          displayName = name.slice(slash + 1);
        }
      }
      list.push({
        name: isRemote ? name : name,
        displayName,
        remote: isRemote ? remote : undefined,
        isRemote,
        current: isRemote ? false : head === "*" || name === branch,
        sha,
        upstream: upstream || undefined,
        ahead: t.ahead,
        behind: t.behind,
        gone: t.gone,
        date: date || undefined,
        subject: subject || undefined,
      });
    }
    return list;
  };
  const local = parse(localRes.ok ? localRes.out : "", false);
  local.sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return (b.date ?? "").localeCompare(a.date ?? "");
  });
  const remote = parse(remoteRes.ok ? remoteRes.out : "", true).sort((a, b) => a.name.localeCompare(b.name));
  return { current: branch, detached, local, remote };
}

export async function createBranch(directoryInput: string, name: string, checkout = true): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const invalid = await validateBranchName(root, name);
  if (invalid) return fail(invalid);
  const branch = name.trim();
  const exists = await execGit(root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
  if (exists.ok) return fail(`Branch "${branch}" already exists.`);
  let res: GitExecResult;
  if (checkout) {
    res = await execGit(root, ["switch", "-c", branch]);
    if (!res.ok) res = await execGit(root, ["checkout", "-b", branch]);
  } else {
    res = await execGit(root, ["branch", branch]);
  }
  return res.ok ? ok(checkout ? `Switched to new branch ${branch}` : `Created branch ${branch}`) : failFrom(res, "Could not create branch");
}

export async function switchBranch(directoryInput: string, name: string): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const target = (name ?? "").trim();
  if (!validRef(target)) return fail("Invalid branch name");
  const branches = await getBranches(root);

  // Remote branch (e.g. origin/feature): switch to an existing local branch or create a tracking branch.
  const remote = branches.remote.find((b) => b.name === target);
  if (remote) {
    const localName = remote.displayName || target.slice(target.indexOf("/") + 1);
    const localExists = branches.local.some((b) => b.name === localName);
    if (localExists) {
      const switchLocal = await execGit(root, ["switch", localName]);
      if (switchLocal.ok) return ok(`Switched to ${localName}`);
      return failFrom(switchLocal, "Could not switch branch");
    }
    let res = await execGit(root, ["switch", "-c", localName, "--track", target]);
    if (!res.ok) res = await execGit(root, ["checkout", "-b", localName, "--track", target]);
    return res.ok ? ok(`Switched to new tracking branch ${localName}`) : failFrom(res, "Could not switch branch");
  }

  let res = await execGit(root, ["switch", target]);
  if (!res.ok) res = await execGit(root, ["checkout", target]);
  return res.ok ? ok(`Switched to ${target}`) : failFrom(res, "Could not switch branch");
}

export async function renameBranch(directoryInput: string, oldName: string, newName: string): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const old = (oldName ?? "").trim();
  if (!validRef(old)) return fail("Invalid current branch name");
  const invalid = await validateBranchName(root, newName);
  if (invalid) return fail(invalid);
  const next = newName.trim();
  if (old === next) return ok("Branch name unchanged");
  const exists = await execGit(root, ["show-ref", "--verify", "--quiet", `refs/heads/${next}`]);
  if (exists.ok) return fail(`Branch "${next}" already exists.`);
  const res = await execGit(root, ["branch", "-m", old, next]);
  return res.ok ? ok(`Renamed ${old} to ${next}`) : failFrom(res, "Could not rename branch");
}

export async function deleteBranch(directoryInput: string, name: string, force = false): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const target = (name ?? "").trim();
  if (!validRef(target)) return fail("Invalid branch name");
  const { branch, detached } = await currentBranch(root);
  if (!detached && target === branch) return fail("Cannot delete the branch you are currently on. Switch to another branch first.");
  const res = await execGit(root, ["branch", force ? "-D" : "-d", "--", target]);
  return res.ok ? ok(`Deleted branch ${target}`) : failFrom(res, "Could not delete branch");
}

/* ------------------------------------------------------------------------- */
/* Remotes: fetch / pull / push / sync                                        */
/* ------------------------------------------------------------------------- */

async function remoteNames(root: string): Promise<string[]> {
  const res = await execGit(root, ["remote"]);
  return res.ok ? res.out.split("\n").map((s) => s.trim()).filter(Boolean) : [];
}

function validateRemoteName(name: string, names: string[]): string | null {
  if (!name) return names.includes("origin") ? null : names[0] ?? "No remotes configured";
  if (name.startsWith("-") || /\s/.test(name)) return "Invalid remote name";
  if (!names.includes(name)) return `Remote "${name}" is not configured`;
  return null;
}

export async function fetchRepo(directoryInput: string, remote?: string): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const names = await remoteNames(root);
  if (!names.length) return fail("No remotes configured. Add a remote before fetching.");
  if (remote) {
    const bad = validateRemoteName(remote, names);
    if (bad) return fail(bad);
  }
  const args = remote ? ["fetch", "--prune", "--", remote] : ["fetch", "--all", "--prune"];
  const res = await execGit(root, args, 180000);
  return res.ok ? ok("Fetched remote changes", cleanOutput(res.out) || cleanOutput(res.err)) : failFrom(res, "git fetch failed");
}

export async function pullRepo(directoryInput: string, opts: { rebase?: boolean } = {}): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const { hasHead, branch, detached } = await currentBranch(root);
  if (!hasHead) return fail("No commits yet — nothing to pull.");
  if (detached) return fail("Cannot pull while HEAD is detached. Switch to a branch first.");
  const names = await remoteNames(root);
  if (!names.length) return fail("No remotes configured. Add a remote before pulling.");
  const hasUpstream = (await execGit(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])).ok;
  if (!hasUpstream) return fail(`Branch "${branch}" has no upstream configured. Push it first to set one.`);
  const args = ["pull", "--no-edit"];
  if (opts.rebase) args.push("--rebase");
  const res = await execGit(root, args, 180000);
  if (res.ok) return ok(cleanOutput(res.out).split("\n")[0] || "Pulled changes", cleanOutput(res.out));
  return failFrom(res, "git pull failed");
}

export async function pushRepo(directoryInput: string, opts: { remote?: string; branch?: string; force?: boolean } = {}): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const { hasHead, branch, detached } = await currentBranch(root);
  if (!hasHead) return fail("No commits yet — commit something before pushing.");
  if (detached) return fail("Cannot push while HEAD is detached. Switch to a branch first.");
  const names = await remoteNames(root);
  if (!names.length) return fail("No remotes configured. Add a remote before pushing.");
  const targetBranch = branch || "main";
  const hasUpstream = (await execGit(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])).ok;
  const args = ["push"];
  if (opts.force) args.push("--force-with-lease");
  let pushedNew = false;
  if (opts.remote) {
    const bad = validateRemoteName(opts.remote, names);
    if (bad) return fail(bad);
    args.push("--set-upstream", "--", opts.remote, targetBranch);
    pushedNew = true;
  } else if (!hasUpstream) {
    const remote = names.includes("origin") ? "origin" : names[0];
    args.push("--set-upstream", "--", remote, targetBranch);
    pushedNew = true;
  }
  const res = await execGit(root, args, 180000);
  return res.ok
    ? ok(pushedNew ? `Published branch ${targetBranch}` : "Pushed commits", cleanOutput(res.out) || cleanOutput(res.err))
    : failFrom(res, "git push failed");
}

export async function syncRepo(directoryInput: string): Promise<GitOperationResult> {
  const state = await getGitState(directoryInput);
  if (!state.isRepo) return fail(state.error || "Not a git repository");
  if (!state.remotes) return fail("No remotes configured. Add a remote before syncing.");
  const fetched = await fetchRepo(state.repoRoot);
  if (!fetched.ok) return fetched;
  const after = await getGitState(state.repoRoot);
  let pulled = ok("Already up to date");
  if (after.upstream && after.behind > 0) pulled = await pullRepo(state.repoRoot);
  if (!pulled.ok) {
    return fail(`Fetch succeeded, but pull failed: ${pulled.error}`);
  }
  const latest = await getGitState(state.repoRoot);
  if (latest.upstream && latest.ahead > 0) {
    const pushed = await pushRepo(state.repoRoot);
    if (!pushed.ok) return fail(`Pull succeeded, but push failed: ${pushed.error}`);
    return ok("Synchronized with remote", [fetched.output, pulled.output, pushed.output].filter(Boolean).join("\n"));
  }
  if (!latest.upstream && latest.branch) {
    const pushed = await pushRepo(state.repoRoot);
    if (!pushed.ok) return fail(`Publish failed: ${pushed.error}`);
    return ok("Published branch and synchronized", [fetched.output, pushed.output].filter(Boolean).join("\n"));
  }
  return ok("Synchronized with remote", [fetched.output, pulled.output].filter(Boolean).join("\n"));
}

export async function getIncomingOutgoing(directoryInput: string): Promise<GitIncomingOutgoing> {
  const empty: GitIncomingOutgoing = { incoming: [], outgoing: [], upstream: null, ahead: 0, behind: 0 };
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return empty;
  const root = resolved.root;
  const { hasHead } = await currentBranch(root);
  if (!hasHead) return empty;
  const up = await execGit(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (!up.ok || !up.out.trim() || up.out.trim() === "@{u}") return empty;
  const upstream = up.out.trim();
  const format = "--format=%H\x1f%h\x1f%s\x1f%an\x1f%ae\x1f%aI\x1f%D\x1f%P";
  const [inc, out, counts] = await Promise.all([
    execGit(root, ["log", format, `HEAD..@{u}`]),
    execGit(root, ["log", format, `@{u}..HEAD`]),
    execGit(root, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]),
  ]);
  let behind = 0;
  let ahead = 0;
  if (counts.ok) {
    const [b, a] = counts.out.trim().split(/\s+/).map(Number);
    behind = Number.isFinite(b) ? b : 0;
    ahead = Number.isFinite(a) ? a : 0;
  }
  return {
    incoming: parseCommitLines(inc.ok ? inc.out : ""),
    outgoing: parseCommitLines(out.ok ? out.out : ""),
    upstream,
    ahead,
    behind,
  };
}

/* ------------------------------------------------------------------------- */
/* History & commits                                                          */
/* ------------------------------------------------------------------------- */

const LOG_FORMAT = "--format=%H\x1f%h\x1f%s\x1f%an\x1f%ae\x1f%aI\x1f%D\x1f%P";

function parseCommitLines(out: string): GitCommit[] {
  const commits: GitCommit[] = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const [hash, shortHash, subject, author, email, date, refs, parents] = line.split("\x1f");
    if (!hash) continue;
    commits.push({
      hash,
      shortHash: shortHash || hash.slice(0, 7),
      subject: subject || "(no subject)",
      author: author || "",
      email: email || "",
      date: date || "",
      refs: refs || undefined,
      parents: parents ? parents.split(" ").filter(Boolean) : [],
    });
  }
  return commits;
}

export async function getHistory(
  directoryInput: string,
  opts: { limit?: number; skip?: number; ref?: string } = {},
): Promise<GitHistoryResult> {
  const empty: GitHistoryResult = { commits: [], hasMore: false };
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return { ...empty, error: resolved.error || undefined };
  const root = resolved.root;
  const { hasHead } = await currentBranch(root);
  if (!hasHead) return empty;
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const skip = Math.max(opts.skip ?? 0, 0);
  const ref = opts.ref && validRef(opts.ref) && !opts.ref.startsWith("-") ? opts.ref : undefined;
  const args = ["log", LOG_FORMAT, "-n", String(limit + 1), "--skip", String(skip)];
  if (ref) args.push(ref);
  const res = await execGit(root, args);
  if (!res.ok) return { ...empty, error: friendlyGitError(res, "Could not read commit history") };
  const all = parseCommitLines(res.out);
  const hasMore = all.length > limit;
  return { commits: all.slice(0, limit), hasMore };
}

export async function getCommitDetails(directoryInput: string, hash: string): Promise<GitCommitDetails | null> {
  if (!validHash(hash)) return null;
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return null;
  const root = resolved.root;
  const res = await execGit(root, ["show", "-s", "--format=%H\x1f%h\x1f%s\x1f%an\x1f%ae\x1f%aI\x1f%P\x1f%b", hash]);
  if (!res.ok) return null;
  const [full, short, subject, author, email, date, parents, body] = res.out.split("\x1f");
  const diff = await getGitDiff(root, { mode: "commit", commit: hash });
  const files = diff.files.map((f) => ({
    path: f.path,
    oldPath: f.oldPath,
    status: f.status || "M",
    additions: f.additions,
    deletions: f.deletions,
  }));
  return {
    hash: full || hash,
    shortHash: short || hash.slice(0, 7),
    subject: subject || "(no subject)",
    body: (body || "").trim(),
    author: author || "",
    email: email || "",
    date: date || "",
    parents: parents ? parents.split(" ").filter(Boolean) : [],
    files,
    diff: { ...diff, commit: hash || undefined, mode: "commit" },
  };
}

/* ------------------------------------------------------------------------- */
/* Stashes, tags, remotes                                                     */
/* ------------------------------------------------------------------------- */

export async function getStashes(directoryInput: string): Promise<GitStash[]> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return [];
  const res = await execGit(resolved.root, ["stash", "list", "--format=%gd\x1f%gs\x1f%aI"]);
  if (!res.ok) return [];
  const out: GitStash[] = [];
  for (const line of res.out.split("\n")) {
    if (!line.trim()) continue;
    const [ref, message, date] = line.split("\x1f");
    if (!ref) continue;
    const idx = Number(ref.match(/\{(\d+)\}/)?.[1] ?? out.length);
    out.push({ ref, index: idx, message: message || `stash@{${idx}}`, date: date || undefined });
  }
  return out;
}

export async function stashPush(directoryInput: string, message?: string, includeUntracked = true): Promise<GitOperationResult> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const state = await getGitState(root);
  if (!state.dirty) return fail("No local changes to stash.");
  const args = ["stash", "push"];
  if (includeUntracked) args.push("--include-untracked");
  const msg = (message ?? "").replace(/\u0000/g, "").trim();
  if (msg) args.push("-m", msg);
  const res = await execGit(root, args, 60000);
  if (!res.ok) return failFrom(res, "git stash failed");
  if (/No local changes/i.test(res.out)) return fail("No local changes to stash.");
  return ok(msg ? `Stashed changes: ${msg}` : "Stashed changes", cleanOutput(res.out));
}

function validateStashRef(ref: string): boolean {
  return /^stash@\{\d+\}$/.test(ref);
}

export async function stashApply(directoryInput: string, ref: string, pop = false): Promise<GitOperationResult> {
  if (!validateStashRef(ref)) return fail("Invalid stash reference");
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const res = await execGit(resolved.root, ["stash", pop ? "pop" : "apply", ref], 60000);
  if (res.ok) return ok(pop ? `Popped ${ref}` : `Applied ${ref}`, cleanOutput(res.out));
  return failFrom(res, "git stash apply failed");
}

export async function stashDrop(directoryInput: string, ref: string): Promise<GitOperationResult> {
  if (!validateStashRef(ref)) return fail("Invalid stash reference");
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const res = await execGit(resolved.root, ["stash", "drop", ref]);
  return res.ok ? ok(`Dropped ${ref}`) : failFrom(res, "git stash drop failed");
}

export async function getTags(directoryInput: string): Promise<GitTag[]> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return [];
  const res = await execGit(resolved.root, [
    "for-each-ref",
    "--sort=-creatordate",
    "--format=%(refname:short)\x1f%(objectname:short)\x1f%(creatordate:iso-strict)\x1f%(subject)",
    "refs/tags",
  ]);
  if (!res.ok) return [];
  return res.out
    .split("\n")
    .filter((l) => l.trim())
    .map((line) => {
      const [name, sha, date, subject] = line.split("\x1f");
      return { name: name || "", sha: sha || undefined, date: date || undefined, subject: subject || undefined };
    })
    .filter((t) => t.name);
}

export async function getRemotes(directoryInput: string): Promise<GitRemote[]> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return [];
  const res = await execGit(resolved.root, ["remote", "-v"]);
  if (!res.ok) return [];
  const map = new Map<string, GitRemote>();
  for (const line of res.out.split("\n")) {
    const m = line.match(/^(\S+)\s+(.+?)\s+\((fetch|push)\)$/);
    if (!m) continue;
    const [, name, url, kind] = m;
    const existing = map.get(name) ?? { name, url, kind: "fetch" as const };
    if (kind === "fetch") {
      existing.url = url;
      existing.kind = "fetch";
    } else if (!existing.pushUrl) existing.pushUrl = url;
    map.set(name, existing);
  }
  return [...map.values()];
}

/* ------------------------------------------------------------------------- */
/* Conflicts                                                                  */
/* ------------------------------------------------------------------------- */

export async function resolveConflict(directoryInput: string, relPath: string, strategy: "ours" | "theirs" | "mark"): Promise<GitOperationResult> {
  if (!isSafeRepoPath(relPath)) return fail("Invalid file path");
  if (!["ours", "theirs", "mark"].includes(strategy)) return fail("Unknown conflict resolution strategy");
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return fail(resolved.error || "Not a git repository");
  const root = resolved.root;
  const unmerged = await execGit(root, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  const conflicted = unmerged.ok ? unmerged.out.split(NUL).filter(Boolean) : [];
  if (!conflicted.includes(relPath)) return fail(`${relPath} is not in a conflicted state.`);
  if (strategy === "ours" || strategy === "theirs") {
    const checkout = await execGit(root, ["checkout", `--${strategy}`, "--", relPath]);
    if (!checkout.ok) return failFrom(checkout, `Could not accept ${strategy === "ours" ? "current" : "incoming"} changes`);
  }
  const add = await execGit(root, ["add", "--", relPath]);
  if (!add.ok) return failFrom(add, "Could not mark conflict as resolved");
  return ok(strategy === "ours" ? `Accepted current change in ${relPath}` : strategy === "theirs" ? `Accepted incoming change in ${relPath}` : `Marked ${relPath} resolved`);
}

/* ------------------------------------------------------------------------- */
/* Generated commit message (deterministic, based on real staged changes)     */
/* ------------------------------------------------------------------------- */

export async function generateCommitMessage(directoryInput: string, scope: "staged" | "all" = "staged"): Promise<{ ok: boolean; message?: string; error?: string }> {
  const resolved = await resolveRepoRoot(directoryInput);
  if ("error" in resolved) return { ok: false, error: resolved.error || "Not a git repository" };
  const root = resolved.root;
  const diff = await getGitDiff(root, { mode: scope === "staged" ? "staged" : "working" });
  if (!diff.isRepo) return { ok: false, error: diff.error || "Not a git repository" };
  const files = diff.files;
  if (!files.length) {
    return { ok: false, error: scope === "staged" ? "Stage changes first to generate a commit message." : "No changes to describe." };
  }
  const statuses = new Set(files.map((f) => f.status || "M"));
  const added = files.filter((f) => f.status === "A" || f.status === "U").length;
  const deleted = files.filter((f) => f.status === "D").length;
  const renamed = files.filter((f) => f.status === "R" || f.status === "C").length;
  const modified = files.length - added - deleted - renamed;
  const verb =
    added === files.length ? "Add" : deleted === files.length ? "Remove" : renamed === files.length ? "Rename" : files.length === 1 && statuses.has("A") ? "Add" : "Update";

  let subject: string;
  if (files.length <= 4) {
    const names: string[] = [];
    for (const f of files) {
      if (f.status === "D") names.push(path.basename(f.path));
      else names.push(path.basename(f.path));
    }
    const unique = [...new Set(names)];
    subject = `${verb} ${unique.join(", ")}`;
  } else {
    const dirs = new Map<string, number>();
    for (const f of files) {
      const top = f.path.includes("/") ? f.path.split("/").slice(0, Math.min(2, f.path.split("/").length - 1)).join("/") : "root";
      dirs.set(top, (dirs.get(top) ?? 0) + 1);
    }
    const top = [...dirs.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([d]) => d);
    subject = `${verb} ${files.length} files${top.length ? ` in ${top.join(", ")}` : ""}`;
  }
  if (subject.length > 72) subject = `${subject.slice(0, 69).trimEnd()}...`;
  const parts: string[] = [];
  if (added) parts.push(`${added} added`);
  if (modified) parts.push(`${modified} modified`);
  if (deleted) parts.push(`${deleted} deleted`);
  if (renamed) parts.push(`${renamed} renamed`);
  const stat = `+${diff.additions} -${diff.deletions}`;
  return { ok: true, message: `${subject}\n\n${parts.join(", ")} (${stat})` };
}

/* ------------------------------------------------------------------------- */
/* Compatibility aliases (old main-process IPC names)                         */
/* ------------------------------------------------------------------------- */

export const gitStage = stagePaths;
export const gitUnstage = unstagePaths;

