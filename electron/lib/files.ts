import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DiffFile, DiffLine, DiffResult, FileTreeNode, GitFileChange, GitState, PackageScript, SearchMatch } from "../../src/shared/types";
import { expandHome } from "./util";

function runGit(dir: string, args: string[], timeout = 15000): { ok: boolean; out: string; err: string } {
  const res = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
  });
  return { ok: res.status === 0, out: (res.stdout ?? "").toString(), err: (res.stderr ?? "").toString() };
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

/** Full VS Code-style git state: repo, branch, ahead/behind, staged & unstaged changes. */
export function getGitState(directoryInput: string): GitState {
  const empty: GitState = {
    isRepo: false,
    repoName: "",
    branch: "",
    upstream: null,
    ahead: 0,
    behind: 0,
    dirty: false,
    staged: [],
    unstaged: [],
    additions: 0,
    deletions: 0,
  };
  const dir = expandHome(directoryInput || "");
  if (!dir || !existsSync(dir)) return { ...empty, error: "Directory does not exist" };
  const inside = runGit(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok) return empty;

  const rootRes = runGit(dir, ["rev-parse", "--show-toplevel"]);
  const root = rootRes.ok ? rootRes.out.trim() : dir;
  const repoName = path.basename(root);

  let branch = "";
  const br = runGit(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (br.ok && br.out.trim() && br.out.trim() !== "HEAD") branch = br.out.trim();
  else {
    const sym = runGit(dir, ["symbolic-ref", "--short", "HEAD"]);
    branch = sym.ok ? sym.out.trim() : "main";
  }

  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const up = runGit(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (up.ok && up.out.trim()) {
    upstream = up.out.trim();
    const counts = runGit(dir, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]);
    if (counts.ok) {
      const [b, a] = counts.out.trim().split(/\s+/).map(Number);
      behind = Number.isFinite(b) ? b : 0;
      ahead = Number.isFinite(a) ? a : 0;
    }
  }

  const staged: GitFileChange[] = [];
  const unstaged: GitFileChange[] = [];
  const st = runGit(dir, ["status", "--porcelain=v1"]);
  if (st.ok) {
    for (const line of st.out.split("\n")) {
      if (!line || line.length < 4) continue;
      const x = line[0];
      const y = line[1];
      let rawPath = line.slice(3);
      let origPath: string | undefined;
      if (rawPath.includes(" -> ")) {
        const parts = rawPath.split(" -> ");
        origPath = parts[0].replace(/^"|"$/g, "");
        rawPath = parts[1];
      }
      rawPath = rawPath.replace(/^"|"$/g, "");
      if (x === "?" && y === "?") {
        unstaged.push({ path: rawPath, status: "U" });
        continue;
      }
      if (x !== " " && x !== "!") staged.push({ path: rawPath, origPath, status: mapStatus(x) });
      if (y !== " " && y !== "!") unstaged.push({ path: rawPath, origPath, status: mapStatus(y) });
    }
  }

  const diff = getProjectDiff(dir);
  return {
    isRepo: true,
    repoName,
    branch,
    upstream,
    ahead,
    behind,
    dirty: staged.length + unstaged.length > 0,
    staged,
    unstaged,
    additions: diff.additions,
    deletions: diff.deletions,
  };
}

export function gitStage(directoryInput: string, paths: string[]): { ok: boolean; error?: string; message?: string } {
  const dir = expandHome(directoryInput || "");
  const args = paths.length ? ["add", "--", ...paths] : ["add", "-A"];
  const res = runGit(dir, args);
  return res.ok ? { ok: true, message: "Staged" } : { ok: false, error: (res.err || res.out || "git add failed").trim() };
}

export function gitUnstage(directoryInput: string, paths: string[]): { ok: boolean; error?: string; message?: string } {
  const dir = expandHome(directoryInput || "");
  const hasHead = runGit(dir, ["rev-parse", "--verify", "HEAD"]).ok;
  let res = hasHead
    ? runGit(dir, paths.length ? ["restore", "--staged", "--", ...paths] : ["restore", "--staged", "--", "."])
    : runGit(dir, ["rm", "-r", "--cached", "--ignore-unmatch", "--", ...(paths.length ? paths : ["."])]);
  if (!res.ok) {
    res = runGit(dir, ["reset", "-q", "HEAD", "--", ...(paths.length ? paths : ["."])]);
  }
  return res.ok ? { ok: true, message: "Unstaged" } : { ok: false, error: (res.err || res.out || "git unstage failed").trim() };
}

export function gitDiscard(directoryInput: string, files: { path: string; untracked?: boolean }[]): { ok: boolean; error?: string; message?: string } {
  const dir = expandHome(directoryInput || "");
  const errors: string[] = [];
  for (const f of files) {
    const rel = f.path;
    const tracked = runGit(dir, ["ls-files", "--error-unmatch", "--", rel]).ok;
    if (f.untracked || !tracked) {
      const target = resolveInProject(dir, rel);
      if (!target) {
        errors.push(`${rel}: outside project`);
        continue;
      }
      try {
        if (existsSync(target)) unlinkSync(target);
      } catch (err: any) {
        errors.push(`${rel}: ${err?.message ?? err}`);
      }
    } else {
      // Restore the working tree version from the index.
      let res = runGit(dir, ["restore", "--worktree", "--", rel]);
      if (!res.ok) res = runGit(dir, ["checkout", "--", rel]);
      if (!res.ok) errors.push(`${rel}: ${(res.err || res.out || "restore failed").trim()}`);
    }
  }
  return errors.length ? { ok: false, error: errors.join("; ") } : { ok: true, message: "Discarded" };
}

export function gitCommit(directoryInput: string, message: string): { ok: boolean; error?: string; message?: string } {
  const dir = expandHome(directoryInput || "");
  const msg = (message || "").trim();
  if (!msg) return { ok: false, error: "Commit message is required" };
  const res = runGit(dir, ["commit", "-m", msg], 60000);
  if (res.ok) {
    const first = res.out.split("\n").find((l) => l.trim());
    return { ok: true, message: first?.trim() || "Committed" };
  }
  return { ok: false, error: (res.err || res.out || "git commit failed").trim() };
}

/* ------------------------- File tree & project search -------------------- */

const IGNORED_DIRS = new Set([".git", "node_modules", ".next", "out", "dist-electron", "release", ".turbo", "coverage", ".DS_Store", "dist", ".cache"]);

export function listProjectTree(directoryInput: string, maxEntries = 1500): FileTreeNode[] {
  const root = expandHome(directoryInput || "");
  if (!root || !existsSync(root)) return [];
  let count = 0;
  function walk(dir: string, depth: number): FileTreeNode[] {
    if (depth > 6 || count >= maxEntries) return [];
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    entries = entries.filter((e) => !(e.isDirectory() && IGNORED_DIRS.has(e.name)) && e.name !== ".DS_Store");
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const out: FileTreeNode[] = [];
    for (const e of entries) {
      if (count >= maxEntries) break;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      count++;
      if (e.isDirectory()) {
        out.push({ name: e.name, path: rel, type: "dir", children: walk(full, depth + 1) });
      } else if (e.isFile()) {
        out.push({ name: e.name, path: rel, type: "file" });
      }
    }
    return out;
  }
  return walk(root, 0);
}

const TEXT_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|go|py|rs|toml|yml|yaml|sh|txt|svg|java|rb|php|c|h|cpp|hpp|sql|xml|env|conf|gitignore|lock)$/i;

export function searchProject(directoryInput: string, query: string, maxMatches = 80): SearchMatch[] {
  const root = expandHome(directoryInput || "");
  const q = (query || "").trim().toLowerCase();
  if (!root || !existsSync(root) || q.length < 1) return [];
  const matches: SearchMatch[] = [];
  let scanned = 0;
  function walk(dir: string, depth: number) {
    if (depth > 7 || matches.length >= maxMatches || scanned > 900) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (matches.length >= maxMatches || scanned > 900) break;
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name)) walk(path.join(dir, e.name), depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      if (!TEXT_EXT.test(e.name) && !e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      let st: import("node:fs").Stats;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.size > 512 * 1024) continue;
      scanned++;
      let content = "";
      try {
        content = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (!content.toLowerCase().includes(q)) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      const lines = content.split("\n");
      for (let i = 0; i < lines.length && matches.length < maxMatches; i++) {
        if (lines[i].toLowerCase().includes(q)) {
          matches.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 240) });
        }
      }
    }
  }
  walk(root, 0);
  return matches;
}

export function getPackageScripts(directoryInput: string): { name?: string; version?: string; scripts: PackageScript[] } {
  const root = expandHome(directoryInput || "");
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const scripts: PackageScript[] = Object.entries(pkg.scripts ?? {}).map(([name, command]) => ({ name, command: String(command) }));
    return { name: pkg.name, version: pkg.version, scripts };
  } catch {
    return { scripts: [] };
  }
}

function git(dir: string, args: string[]): { ok: boolean; out: string } {
  const res = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 12000,
  });
  return { ok: res.status === 0, out: (res.stdout ?? "").toString() };
}

function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      current = null;
      continue;
    }
    if (line.startsWith("+++ ") && !line.startsWith("+++ /dev/null")) {
      const p = line.slice(4).replace(/^b\//, "").replace(/\t.+$/, "").trim();
      // If we already pushed lines into the previous file with the same path, reuse it.
      let file = files.find((f) => f.path === p);
      if (!file) {
        file = { path: p, additions: 0, deletions: 0, lines: [] };
        files.push(file);
      }
      current = file;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("--- ") || line.startsWith("index ") || line.startsWith("new file mode") || line.startsWith("deleted file mode") || line.startsWith("old mode") || line.startsWith("new mode")) {
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      current.lines.push({ type: "hunk", text: line });
      continue;
    }
    if (line.startsWith("\\ No newline")) continue;
    if (line.startsWith("+")) {
      current.additions++;
      current.lines.push({ type: "add", text: line.slice(1), newNo: newLine++ });
    } else if (line.startsWith("-")) {
      current.deletions++;
      current.lines.push({ type: "del", text: line.slice(1), oldNo: oldLine++ });
    } else if (line.startsWith(" ")) {
      current.lines.push({ type: "ctx", text: line.slice(1), oldNo: oldLine++, newNo: newLine++ });
    }
  }
  return files;
}

export function getProjectDiff(directoryInput: string): DiffResult {
  const dir = expandHome(directoryInput || "");
  const empty: DiffResult = { files: [], additions: 0, deletions: 0, isRepo: false };
  if (!dir || !existsSync(dir)) return { ...empty, error: "Directory does not exist" };
  const inside = git(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok) return empty;
  const hasHead = git(dir, ["rev-parse", "--verify", "HEAD"]).ok;
  const diffParts: string[] = [];
  if (hasHead) {
    const all = git(dir, ["diff", "--no-color", "--no-ext-diff", "-U3", "HEAD"]);
    if (all.out) diffParts.push(all.out);
  } else {
    const staged = git(dir, ["diff", "--no-color", "--no-ext-diff", "--cached", "-U3"]);
    const unstaged = git(dir, ["diff", "--no-color", "--no-ext-diff", "-U3"]);
    if (staged.out) diffParts.push(staged.out);
    if (unstaged.out && unstaged.out !== staged.out) diffParts.push(unstaged.out);
  }
  const byPath = new Map<string, DiffFile>();
  for (const part of diffParts) {
    for (const f of parseUnifiedDiff(part)) {
      const existing = byPath.get(f.path);
      if (existing) {
        existing.lines.push(...f.lines);
        existing.additions += f.additions;
        existing.deletions += f.deletions;
      } else byPath.set(f.path, f);
    }
  }
  // Untracked files as all-added diffs
  const untracked = git(dir, ["ls-files", "--others", "--exclude-standard"]);
  if (untracked.ok) {
    for (const rel of untracked.out.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 40)) {
      if (sizeOf(path.join(dir, rel)) > 1024 * 1024) continue;
      try {
        const buf = readFileSync(path.join(dir, rel));
        if (buf.includes(0)) {
          byPath.set(rel, { path: rel, additions: 0, deletions: 0, lines: [{ type: "meta", text: "Binary file" }], untracked: true, binary: true });
          continue;
        }
        const contentLines = buf.toString("utf8").split("\n");
        if (contentLines[contentLines.length - 1] === "") contentLines.pop();
        const lines: DiffLine[] = [{ type: "hunk", text: `@@ -0,0 +1,${contentLines.length} @@ (new file)` }];
        contentLines.slice(0, 800).forEach((l, idx) => lines.push({ type: "add", text: l, newNo: idx + 1 }));
        byPath.set(rel, { path: rel, additions: contentLines.length, deletions: 0, lines, untracked: true });
      } catch {
        /* ignore unreadable */
      }
    }
  }
  const files = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  return { files, additions, deletions, isRepo: true };
}

function sizeOf(p: string): number {
  try {
    return statSync(p).size;
  } catch {
    return 0;
  }
}

/** Resolve a path inside a project directory, guarding against path traversal. */
export function resolveInProject(projectDirInput: string, relPath: string): string | null {
  const dir = path.resolve(expandHome(projectDirInput || ""));
  const target = path.resolve(dir, relPath);
  if (target !== dir && !target.startsWith(dir + path.sep)) return null;
  return target;
}

export function readProjectFile(projectDir: string, relPath: string): { content: string; exists: boolean; error?: string } {
  const target = resolveInProject(projectDir, relPath);
  if (!target) return { content: "", exists: false, error: "Path is outside the project directory" };
  if (!existsSync(target)) return { content: "", exists: false };
  try {
    const st = statSync(target);
    if (!st.isFile()) return { content: "", exists: false, error: "Not a file" };
    if (st.size > 2 * 1024 * 1024) return { content: "", exists: true, error: "File is too large to edit (>2MB)" };
    return { content: readFileSync(target, "utf8"), exists: true };
  } catch (err: any) {
    return { content: "", exists: false, error: err?.message ?? String(err) };
  }
}

export function writeProjectFile(projectDir: string, relPath: string, content: string): { ok: boolean; error?: string } {
  const target = resolveInProject(projectDir, relPath);
  if (!target) return { ok: false, error: "Path is outside the project directory" };
  if (typeof content !== "string" || content.length > 4 * 1024 * 1024) return { ok: false, error: "Content too large" };
  try {
    writeFileSync(target, content, "utf8");
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

export function projectFileExists(projectDir: string, relPath: string): boolean {
  const target = resolveInProject(projectDir, relPath);
  if (!target) return false;
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}
