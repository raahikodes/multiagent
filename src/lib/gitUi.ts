import { relativeTime } from "./format";

/** Icon name (mapped by <Ms />) for a file extension. */
export function fileIcon(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return "code";
  if (["json", "lock"].includes(ext)) return "data_object";
  if (["css", "scss", "less"].includes(ext)) return "tag";
  if (["html", "xml", "svg"].includes(ext)) return "html";
  if (["md", "mdx", "txt"].includes(ext)) return "description";
  if (["yml", "yaml", "toml", "conf", "ini"].includes(ext)) return "tune";
  if (["png", "jpg", "jpeg", "webp", "gif", "ico"].includes(ext)) return "image";
  return "description";
}

/** Tailwind text color class for a file's extension icon. */
export function fileTextCls(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return "text-brand";
  if (["json", "lock", "yml", "yaml", "toml"].includes(ext)) return "text-warning";
  if (["css", "scss", "less", "html", "xml", "svg"].includes(ext)) return "text-light-on-surface-variant";
  if (["md", "mdx", "txt"].includes(ext)) return "text-light-on-surface-variant";
  if (["py", "go", "rs", "sh", "java", "rb", "php"].includes(ext)) return "text-light-secondary";
  return "text-light-on-surface-variant";
}

/** Tailwind text color for a git status letter. */
export function statusCls(status?: string): string {
  switch (status) {
    case "A":
    case "U":
      return "text-success";
    case "D":
      return "text-light-error";
    case "R":
    case "C":
      return "text-brand";
    case "M":
    default:
      return "text-warning";
  }
}

/** Background + text classes for a status badge. */
export function statusBadgeCls(status?: string): string {
  switch (status) {
    case "A":
    case "U":
      return "bg-success-container text-on-success-container";
    case "D":
      return "bg-light-error-container text-light-on-error-container";
    case "R":
    case "C":
      return "bg-light-secondary-container text-light-on-secondary-container";
    default:
      return "bg-warning-container text-on-warning-container";
  }
}

export function statusLabel(status?: string): string {
  switch (status) {
    case "A":
      return "A";
    case "D":
      return "D";
    case "U":
      return "U";
    case "R":
      return "R";
    case "C":
      return "C";
    default:
      return "M";
  }
}

export function statusTitle(status?: string): string {
  switch (status) {
    case "A":
      return "Added";
    case "D":
      return "Deleted";
    case "U":
      return "Untracked";
    case "R":
      return "Renamed";
    case "C":
      return "Conflict";
    default:
      return "Modified";
  }
}

/** Relative time from a git ISO date string. */
export function gitRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return relativeTime(ts);
}

/** Split a repo-relative path into directory and file name. */
export function splitRepoPath(p: string): { dir: string; name: string } {
  const idx = p.lastIndexOf("/");
  if (idx < 0) return { dir: "", name: p };
  return { dir: p.slice(0, idx), name: p.slice(idx + 1) };
}

export interface DirGroup<T> {
  dir: string;
  files: T[];
}

/** Group changed files by their containing directory (sorted). */
export function groupByDirectory<T extends { path: string }>(files: T[]): DirGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const f of files) {
    const { dir } = splitRepoPath(f.path);
    const arr = map.get(dir);
    if (arr) arr.push(f);
    else map.set(dir, [f]);
  }
  return [...map.entries()]
    .sort((a, b) => {
      if (a[0] === "") return -1;
      if (b[0] === "") return 1;
      return a[0].localeCompare(b[0]);
    })
    .map(([dir, list]) => ({ dir, files: list.sort((a, b) => a.path.localeCompare(b.path)) }));
}

/** Branch label for a commit's refs decoration. */
export function primaryRef(refs?: string): string | null {
  if (!refs) return null;
  const parts = refs
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r && !r.startsWith("HEAD ->") && r !== "HEAD" && !r.startsWith("tag:"))
    .map((r) => r.replace(/^HEAD -> /, "").replace(/^origin\//, ""));
  const head = refs.split(",").map((r) => r.trim()).find((r) => r.startsWith("HEAD -> "));
  if (head) return head.replace("HEAD -> ", "");
  return parts[0] ?? null;
}
