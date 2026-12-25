import { existsSync, lstatSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FileTreeNode, PackageScript, SearchMatch } from "../../src/shared/types";
import { expandHome } from "./util";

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
