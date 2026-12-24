import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DiffFile, DiffLine, DiffResult } from "../../src/shared/types";
import { expandHome } from "./util";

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
