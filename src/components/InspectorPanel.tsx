"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { bridge, hasBridge } from "@/lib/bridge";
import { formatTokens, relativeTime, shortPath } from "@/lib/format";
import type { GitFileChange, GitState } from "@/shared/types";

interface GitTreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  status?: string;
  untracked?: boolean;
  children?: GitTreeNode[];
}

function buildGitTree(files: GitFileChange[]): GitTreeNode[] {
  const root: GitTreeNode[] = [];
  const dirMap = new Map<string, GitTreeNode>();
  for (const f of files) {
    const parts = f.path.split("/");
    let current = root;
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      let node = dirMap.get(prefix);
      if (!node) {
        node = { name: parts[i], path: prefix, type: "dir", children: [] };
        dirMap.set(prefix, node);
        current.push(node);
      }
      current = node.children!;
    }
    current.push({ name: parts[parts.length - 1], path: f.path, type: "file", status: f.status, untracked: f.status === "U" });
  }
  const sort = (nodes: GitTreeNode[]) => {
    nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    nodes.forEach((n) => n.children && sort(n.children));
  };
  sort(root);
  return root;
}

function fileIcon(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return "code";
  if (["json", "lock"].includes(ext)) return "data_object";
  if (["css", "scss", "less"].includes(ext)) return "tag";
  if (["html", "xml", "svg"].includes(ext)) return "html";
  if (["md", "mdx", "txt"].includes(ext)) return "description";
  if (["yml", "yaml", "toml", "conf", "ini"].includes(ext)) return "tune";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  return "description";
}

const statusCls = (s?: string) =>
  s === "A" || s === "U" ? "text-success" : s === "D" ? "text-light-error" : s === "R" || s === "C" ? "text-light-primary" : "text-warning";

const fileTextCls = (name: string): string => {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "scss"].includes(ext)) return "text-light-primary";
  if (["json", "lock", "yml", "yaml", "toml"].includes(ext)) return "text-warning";
  if (["md", "mdx", "txt"].includes(ext)) return "text-light-on-surface-variant";
  if (["py", "go", "rs", "sh", "html"].includes(ext)) return "text-light-secondary";
  return "text-light-on-surface-variant";
};

const statusLabel = (s?: string) => (s === "U" ? "U" : s || "M");

function Card({ icon, title, right, children }: { icon: string; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="shrink-0 rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-gutter-xs">
        <div className="flex items-center gap-gutter-xs text-light-on-surface-variant min-w-0">
          <Ms name={icon} className="text-[15px] shrink-0" />
          <span className="font-label text-[11px] uppercase tracking-wide whitespace-nowrap">{title}</span>
        </div>
        {right && <span className="shrink-0 inline-flex">{right}</span>}
      </div>
      {children}
    </section>
  );
}

export function InspectorPanel() {
  const view = useApp((s) => s.view);
  const project = useApp((s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null);
  const projects = useApp((s) => s.projects);
  const provider = useActiveProvider();
  const terminalTabs = useApp((s) => s.terminalTabs);
  const shellInfo = useApp((s) => s.shellInfo);
  const messages = useApp((s) => s.messages);
  const contextUsage = useApp((s) => s.contextUsage);
  const runLogs = useApp((s) => s.runLogs);
  const running = useApp((s) => s.running);
  const composerModel = useApp((s) => s.composerModel);
  const setView = useApp((s) => s.setView);
  const setActiveTerminal = useApp((s) => s.setActiveTerminal);
  const pushToast = useApp((s) => s.pushToast);

  const directory = project?.directory || "";

  /* ------------------------------ Git state ------------------------------ */
  const [git, setGit] = useState<GitState | null>(null);
  const [commitMessage, setCommitMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [commitMenu, setCommitMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; file: GitFileChange; staged: boolean } | null>(null);

  const refreshGit = useCallback(async () => {
    if (!directory || !hasBridge()) {
      setGit(null);
      return;
    }
    try {
      setGit(await bridge().projects.gitState(directory));
    } catch {
      setGit(null);
    }
  }, [directory]);

  useEffect(() => {
    setGit(null);
    refreshGit();
  }, [refreshGit]);

  useEffect(() => {
    if (!directory) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) refreshGit();
    }, 5000);
    const onFocus = () => refreshGit();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshGit, directory]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", close);
    };
  }, [ctxMenu]);

  const staged = git?.staged ?? [];
  const unstaged = git?.unstaged ?? [];
  const totalChanges = staged.length + unstaged.length;
  const stagedTree = useMemo(() => buildGitTree(staged), [staged]);
  const unstagedTree = useMemo(() => buildGitTree(unstaged), [unstaged]);

  const doStage = async (paths: string[]) => {
    if (!directory) return;
    const res = await bridge().projects.gitStage(directory, paths);
    if (!res.ok) pushToast(res.error ?? "Stage failed", "error");
    await refreshGit();
  };
  const doUnstage = async (paths: string[]) => {
    if (!directory) return;
    const res = await bridge().projects.gitUnstage(directory, paths);
    if (!res.ok) pushToast(res.error ?? "Unstage failed", "error");
    await refreshGit();
  };
  const doDiscard = async (files: { path: string; untracked?: boolean }[]) => {
    if (!directory || !files.length) return;
    const label = files.length === 1 ? files[0].path : `${files.length} files`;
    if (!window.confirm(`Discard changes in ${label}? This cannot be undone.`)) return;
    const res = await bridge().projects.gitDiscard(directory, files);
    if (!res.ok) pushToast(res.error ?? "Discard failed", "error");
    else pushToast(`Discarded changes in ${label}`, "info");
    await refreshGit();
  };
  const doCommit = async (stageAll = false) => {
    if (!directory || committing) return;
    setCommitMenu(false);
    if (stageAll && unstaged.length) await doStage([]);
    if (!commitMessage.trim()) {
      pushToast("Enter a commit message first", "info");
      return;
    }
    setCommitting(true);
    try {
      const res = await bridge().projects.gitCommit(directory, commitMessage.trim());
      if (res.ok) {
        pushToast(res.message ?? "Committed", "success");
        setCommitMessage("");
        await refreshGit();
      } else pushToast(res.error ?? "Commit failed", "error");
    } finally {
      setCommitting(false);
    }
  };

  const generateMessage = () => {
    const files = [...staged, ...unstaged];
    if (!files.length) {
      pushToast("No changes to describe", "info");
      return;
    }
    const base = files[0].path.split("/").pop()?.replace(/\.[^.]+$/, "") || files[0].path;
    setCommitMessage(files.length === 1 ? `Update ${base}` : `Update ${files.length} files`);
  };

  const toggleFolder = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openInEditor = (path: string) => {
    const st = useApp.getState();
    st.setSelectedEditFile(path);
    st.setWorkspaceTab("edit");
    st.setView("workspace");
  };

  const renderTree = (nodes: GitTreeNode[], stagedList: boolean, depth = 0): React.ReactNode => (
    <div className="flex flex-col">
      {nodes.map((node) => {
        if (node.type === "dir") {
          const key = `${stagedList ? "s" : "u"}:${node.path}`;
          const isCollapsed = collapsed.has(key);
          return (
            <div key={node.path}>
              <button
                type="button"
                onClick={() => toggleFolder(key)}
                className="w-full flex items-center gap-0.5 py-[2.5px] pr-1 rounded hover:bg-light-surface-container-low text-left"
                style={{ paddingLeft: 4 + depth * 12 }}
              >
                <Ms name={isCollapsed ? "chevron_right" : "expand_more"} className="text-[14px] text-light-on-surface-variant shrink-0" />
                <span className="font-mono text-mono-sm text-light-on-surface truncate">{node.name}</span>
              </button>
              {!isCollapsed && node.children && renderTree(node.children, stagedList, depth + 1)}
            </div>
          );
        }
        const change: GitFileChange = { path: node.path, status: node.status ?? "M" };
        return (
          <div
            key={node.path}
            role="button"
            tabIndex={0}
            title={node.path}
            onClick={() => openInEditor(node.path)}
            onKeyDown={(e) => e.key === "Enter" && openInEditor(node.path)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY, file: change, staged: stagedList });
            }}
            className="group flex items-center justify-between gap-1 py-[2.5px] pr-1 rounded hover:bg-light-surface-container-low cursor-pointer"
            style={{ paddingLeft: 4 + depth * 12 + 14 }}
          >
            <span className="flex items-center gap-1 min-w-0">
              <Ms name={fileIcon(node.name)} className={`text-[14px] shrink-0 ${fileTextCls(node.name)}`} />
              <span className="font-mono text-mono-sm text-light-on-surface truncate">{node.name}</span>
            </span>
            <span className="flex items-center gap-0.5 shrink-0">
              <span className="hidden group-hover:flex items-center gap-0.5">
                {stagedList ? (
                  <button
                    type="button"
                    title="Unstage Changes"
                    className="p-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                    onClick={(e) => {
                      e.stopPropagation();
                      doUnstage([node.path]);
                    }}
                  >
                    <Ms name="remove" className="text-[13px]" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      title="Open File"
                      className="p-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                      onClick={(e) => {
                        e.stopPropagation();
                        openInEditor(node.path);
                      }}
                    >
                      <Ms name="open_in_new" className="text-[12px]" />
                    </button>
                    <button
                      type="button"
                      title="Discard Changes"
                      className="p-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                      onClick={(e) => {
                        e.stopPropagation();
                        doDiscard([{ path: node.path, untracked: node.untracked }]);
                      }}
                    >
                      <Ms name="undo" className="text-[12px]" />
                    </button>
                    <button
                      type="button"
                      title="Stage Changes"
                      className="p-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                      onClick={(e) => {
                        e.stopPropagation();
                        doStage([node.path]);
                      }}
                    >
                      <Ms name="add" className="text-[14px]" />
                    </button>
                  </>
                )}
              </span>
              <span className={`font-mono text-mono-sm w-3.5 text-center ${statusCls(node.status)}`}>{statusLabel(node.status)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );

  /* ------------------------- Context / activity --------------------------- */
  const latestTokens = useMemo(() => [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens, [messages]);
  const contextTotal = contextUsage ? contextUsage.input + contextUsage.output : latestTokens ? (latestTokens.input ?? 0) + (latestTokens.output ?? 0) : 0;
  const contextPct = contextTotal > 0 ? Math.min(100, Math.round((contextTotal / 200_000) * 100)) : 0;
  const providerLogs = runLogs.filter((l) => l.providerId === (provider?.id ?? "opencode")).slice(-40);
  const activeTerminal = terminalTabs.find((t) => t.started && !t.exited);
  const runningShells = terminalTabs.filter((t) => t.kind === "shell" && !t.exited).length;
  const runningHere = running.filter((r) => r.providerId === provider?.id);
  const isShell = view === "shell";

  return (
    <aside className="w-[272px] shrink-0 border-l border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-md overflow-y-auto min-h-0">
      {/* Card 1: Project & Workspace */}
      <Card
        icon="folder_open"
        title="Project & Workspace"
        right={
          directory ? (
            <button type="button" title="Open workspace folder" aria-label="Open workspace folder" className="text-light-on-surface-variant hover:text-light-on-surface transition-colors" onClick={() => hasBridge() && bridge().shell.openPath(directory)}>
              <Ms name="open_in_new" className="text-[15px]" />
            </button>
          ) : undefined
        }
      >
        {project ? (
          <>
            <div className="flex flex-col gap-0.5">
              <span className="font-title text-title-md text-light-on-surface truncate">{project.name}</span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant break-all">{shortPath(project.directory)}</span>
            </div>
            <div className="pt-gutter-xs border-t border-light-outline-variant flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">Git branch</span>
                <span className="font-mono text-mono-sm text-light-on-surface">{git?.branch ?? project.vcs?.branch ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">Working tree</span>
                {totalChanges > 0 || git?.dirty ? (
                  <span className="font-label text-label-sm text-warning tabular-nums">{totalChanges || project.vcs?.changes?.length || 0} changed</span>
                ) : (
                  <span className="font-label text-label-sm text-success">clean</span>
                )}
              </div>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => setView("projects")} className="text-left font-body text-body-sm text-light-primary hover:underline">
            Choose a project to inspect files &amp; source control…
          </button>
        )}
      </Card>

      {/* Card 2: Source Control — VS Code git workflow */}
      <section className="shrink-0 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col overflow-hidden">
        <div className="px-gutter-md py-gutter-sm border-b border-light-outline-variant flex items-center justify-between gap-gutter-xs">
          <div className="flex items-center gap-gutter-xs text-light-on-surface-variant shrink-0">
            <Ms name="fork_right" className="text-[15px] shrink-0" />
            <span className="font-label text-[11px] uppercase tracking-wide whitespace-nowrap">Source Control</span>
          </div>
          <div className="flex items-center gap-0.5 text-light-on-surface-variant relative">
            <button type="button" title="Stage All Changes" aria-label="Stage All Changes" disabled={!unstaged.length} onClick={() => doStage([])} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface disabled:opacity-35 transition-colors">
              <Ms name="done_all" className="text-[15px]" />
            </button>
            <button type="button" title="Refresh" aria-label="Refresh" onClick={refreshGit} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors">
              <Ms name="refresh" className="text-[15px]" />
            </button>
            <button type="button" title="More Actions" aria-label="More Actions" onClick={() => setMoreMenu((v) => !v)} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors">
              <Ms name="more_horiz" className="text-[15px]" />
            </button>
            {moreMenu && (
              <div className="absolute right-0 top-6 z-40 w-44 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1">
                <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doStage([]); }}>
                  Stage All Changes
                </button>
                <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doUnstage([]); }}>
                  Unstage All Changes
                </button>
                <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] text-light-error hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doDiscard(unstaged.map((f) => ({ path: f.path, untracked: f.status === "U" }))); }}>
                  Discard All Changes
                </button>
                <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); refreshGit(); }}>
                  Refresh
                </button>
              </div>
            )}
          </div>
        </div>

        {!directory ? (
          <div className="p-gutter-md">
            <div className="rounded-md border border-dashed border-light-outline-variant p-4 text-center">
              <Ms name="fork_right" className="text-[22px] text-light-outline" />
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">No project selected.</p>
              <button type="button" onClick={() => setView("projects")} className="mt-2 px-3 py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm">
                Choose project
              </button>
            </div>
          </div>
        ) : git && !git.isRepo ? (
          <div className="p-gutter-md">
            <div className="rounded-md border border-dashed border-light-outline-variant p-4 text-center">
              <Ms name="fork_right" className="text-[22px] text-light-outline" />
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">This folder is not a git repository.</p>
            </div>
          </div>
        ) : (
          <div className="p-gutter-xs flex flex-col gap-gutter-xs">
            {/* REPOSITORIES */}
            <div className="px-gutter-xs py-0.5 flex items-center gap-1 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">
              <Ms name="expand_more" className="text-[15px]" />
              Repositories
            </div>
            <div className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-light-surface-container-low border border-light-outline-variant min-w-0">
              <Ms name="folder_open" className="text-[14px] text-light-on-surface-variant shrink-0" />
              <span className="font-body text-[12px] text-light-on-surface truncate flex-1" title={git?.upstream ?? "local branch"}>
                {git?.repoName || project?.name || "repository"}
              </span>
              <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-light-on-surface-variant shrink-0" title="Branch">
                <Ms name="fork_right" className="text-[12px]" />
                <span className="max-w-[52px] truncate">
                  {git?.branch ?? "main"}
                  {git?.dirty ? "*" : ""}
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] text-light-on-surface-variant shrink-0" title={git?.upstream ? `${git.ahead} ahead, ${git.behind} behind ${git.upstream}` : "No upstream configured"}>
                <Ms name="sync" className="text-[12px]" />
                {git?.behind ?? 0}↓ {git?.ahead ?? 0}↑
              </span>
            </div>

            {/* CHANGES header */}
            <div className="px-gutter-xs py-0.5 flex items-center justify-between text-light-on-surface-variant">
              <span className="flex items-center gap-1 font-label text-label-sm uppercase tracking-wider">
                <Ms name="expand_more" className="text-[15px]" />
                Changes
              </span>
              <span className="flex items-center gap-0.5">
                <button type="button" title="Stage All Changes" disabled={!unstaged.length} onClick={() => doStage([])} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface disabled:opacity-35">
                  <Ms name="done_all" className="text-[14px]" />
                </button>
                <button type="button" title="Unstage All Changes" disabled={!staged.length} onClick={() => doUnstage([])} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface disabled:opacity-35">
                  <Ms name="remove_done" className="text-[14px]" />
                </button>
                <button type="button" title="Refresh" onClick={refreshGit} className="p-0.5 rounded hover:bg-light-surface-container-low hover:text-light-on-surface">
                  <Ms name="refresh" className="text-[14px]" />
                </button>
              </span>
            </div>

            {/* Commit box */}
            <div className="mx-0 rounded-md border border-light-outline-variant bg-light-surface-container-lowest focus-within:border-light-primary transition-colors">
              <div className="relative">
                <textarea
                  rows={1}
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      doCommit(false);
                    }
                  }}
                  placeholder="Update styling"
                  aria-label="Commit message"
                  className="w-full resize-none bg-transparent border-0 px-2 pt-1.5 pb-1 pr-7 font-body text-[12px] leading-[17px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-0"
                />
                <button type="button" title="Generate commit message" aria-label="Generate commit message" onClick={generateMessage} className="absolute top-1 right-1 p-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low">
                  <Ms name="auto_awesome" className="text-[14px]" />
                </button>
              </div>
              <div className="flex items-stretch border-t border-light-outline-variant relative">
                <button
                  type="button"
                  disabled={committing || !commitMessage.trim()}
                  onClick={() => doCommit(false)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-bl-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-45 font-label text-label-lg transition-colors"
                >
                  <Ms name={committing ? "progress_activity" : "check"} className={`text-[15px] ${committing ? "animate-spin" : ""}`} />
                  Commit
                </button>
                <button type="button" title="Commit options" aria-label="Commit options" onClick={() => setCommitMenu((v) => !v)} className="px-1 rounded-br-md bg-light-primary text-light-on-primary hover:bg-light-primary-container border-l border-white/30">
                  <Ms name="expand_more" className="text-[15px]" />
                </button>
                {commitMenu && (
                  <div className="absolute right-0 top-8 z-40 w-44 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1">
                    <button type="button" className="w-full text-left px-3 py-1.5 font-body text-[12px] hover:bg-light-surface-container-low" onClick={() => doCommit(false)}>
                      Commit
                    </button>
                    <button type="button" className="w-full text-left px-3 py-1.5 font-body text-[12px] hover:bg-light-surface-container-low" onClick={() => doCommit(true)}>
                      Stage All &amp; Commit
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Staged Changes */}
            {staged.length > 0 && (
              <div className="flex flex-col">
                <button type="button" onClick={() => setStagedOpen((v) => !v)} className="px-gutter-xs py-1 flex items-center justify-between text-light-on-surface-variant">
                  <span className="flex items-center gap-1">
                    <Ms name={stagedOpen ? "expand_more" : "chevron_right"} className="text-[15px]" />
                    <span className="font-label text-label-sm uppercase tracking-wider">Staged Changes</span>
                  </span>
                  <span className="font-mono text-mono-sm px-1.5 rounded-full bg-light-surface-container text-light-on-surface tabular-nums">{staged.length}</span>
                </button>
                {stagedOpen && renderTree(stagedTree, true)}
              </div>
            )}

            {/* Changes */}
            <div className="flex flex-col">
              <button type="button" onClick={() => setChangesOpen((v) => !v)} className="px-gutter-xs py-1 flex items-center justify-between text-light-on-surface-variant">
                <span className="flex items-center gap-1">
                  <Ms name={changesOpen ? "expand_more" : "chevron_right"} className="text-[15px]" />
                  <span className="font-label text-label-sm uppercase tracking-wider">Changes</span>
                </span>
                <span className="font-mono text-mono-sm px-1.5 rounded-full bg-light-surface-container text-light-on-surface tabular-nums">{unstaged.length}</span>
              </button>
              {changesOpen &&
                (unstaged.length > 0 ? (
                  renderTree(unstagedTree, false)
                ) : (
                  <p className="px-1 py-1.5 font-body text-[12px] text-light-on-surface-variant">{staged.length > 0 ? "No unstaged changes." : "Working tree clean — no changes to commit."}</p>
                ))}
            </div>
          </div>
        )}
      </section>

      {isShell ? (
        <>
          {/* Shell Environment */}
          <Card icon="terminal" title="Shell Environment">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">Shell</span>
                <span className="font-mono text-mono-sm text-light-on-surface">{shellInfo.shell}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">Node</span>
                <span className="font-mono text-mono-sm text-light-on-surface tabular-nums">{shellInfo.node}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant">Sandbox</span>
                <span className="font-label text-label-sm text-light-secondary">Native CLI</span>
              </div>
            </div>
          </Card>

          {/* Active Processes */}
          <Card
            icon="memory"
            title="Active Processes"
            right={<span className="font-mono text-mono-sm px-1.5 py-0.5 rounded bg-success-container text-on-success-container tabular-nums">{terminalTabs.filter((t) => t.started && !t.exited).length}</span>}
          >
            {terminalTabs.length === 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant">No terminal processes running.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {terminalTabs.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTerminal(t.id);
                        setView("shell");
                      }}
                      className="w-full flex items-center justify-between gap-2 text-left hover:bg-light-surface-container-low rounded px-1 py-0.5 -mx-1"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${t.started && !t.exited ? "bg-success" : "bg-light-outline"}`} />
                        <span className="font-mono text-mono-sm text-light-on-surface truncate">{t.kind === "agent" ? `${t.title}` : "zsh · MultiAgent"}</span>
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">pid {t.pid ?? "—"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : (
        <>
          {/* Context Usage */}
          <Card icon="bolt" title="Context Usage">
            <div className="flex items-center justify-between">
              <span className="font-body text-body-sm text-light-on-surface-variant">Session tokens</span>
              <span className="font-mono text-mono-sm text-light-on-surface tabular-nums">{formatTokens(contextTotal)}</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-light-surface-container overflow-hidden">
              <div className="h-full bg-light-primary rounded-full transition-all" style={{ width: `${Math.max(contextTotal ? 4 : 0, contextPct)}%` }} />
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">{contextTotal > 0 ? `${contextPct}% of ~200k window` : "No usage reported yet"}</span>
            <div className="pt-gutter-xs border-t border-light-outline-variant flex flex-col gap-1">
              <div className="flex items-center justify-between gap-gutter-xs">
                <span className="font-body text-body-sm text-light-on-surface-variant">Model</span>
                <span className="font-mono text-mono-sm text-light-on-surface truncate max-w-[150px]" title={composerModel || undefined}>
                  {composerModel || provider?.models?.[0]?.id || "provider default"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-gutter-xs">
                <span className="font-body text-body-sm text-light-on-surface-variant">Provider</span>
                <span className="font-label text-label-sm text-light-on-surface">{provider?.name ?? "OpenCode"}</span>
              </div>
            </div>
          </Card>

          {/* Agent Activity */}
          <Card icon="schedule" title="Agent Activity">
            {runningHere.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {runningHere.map((r) => (
                  <div key={r.runId} className="flex items-center gap-2">
                    <Ms name="progress_activity" className="text-[15px] text-light-primary animate-spin shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-label text-label-sm text-light-on-surface truncate">{r.label || "Running task"}</div>
                      <div className="font-body text-[11px] text-light-on-surface-variant">running</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant">{provider?.name ?? "OpenCode"} is idle.</p>
            )}
          </Card>

          {/* Execution Logs */}
          <Card
            icon="terminal"
            title="Execution Logs"
            right={
              <button type="button" title="Open Shell logs" aria-label="Open Shell logs" onClick={() => setView("shell")} className="text-light-on-surface-variant hover:text-light-on-surface transition-colors">
                <Ms name="open_in_new" className="text-[15px]" />
              </button>
            }
          >
            <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-gutter-sm max-h-36 overflow-y-auto">
              {providerLogs.length === 0 ? (
                <p className="font-mono text-mono-sm text-light-on-surface-variant text-pretty">No execution logs yet. Run a prompt to stream process output here.</p>
              ) : (
                providerLogs.map((l, i) => (
                  <div key={i} className="font-mono text-[11px] leading-relaxed text-light-on-surface-variant break-words">
                    <span className="text-light-outline">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span> {l.line}
                  </div>
                ))
              )}
            </div>
          </Card>
        </>
      )}

      {/* VS Code-style context menu */}
      {ctxMenu && (
        <div
          className="fixed z-[120] w-44 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1"
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 190), top: Math.min(ctxMenu.y, window.innerHeight - 150) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { openInEditor(ctxMenu.file.path); setCtxMenu(null); }}>
            Open File
          </button>
          {ctxMenu.staged ? (
            <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { doUnstage([ctxMenu.file.path]); setCtxMenu(null); }}>
              Unstage Changes
            </button>
          ) : (
            <>
              <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { doStage([ctxMenu.file.path]); setCtxMenu(null); }}>
                Stage Changes
              </button>
              <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12px] text-light-error hover:bg-light-surface-container-low" onClick={() => { doDiscard([{ path: ctxMenu.file.path, untracked: ctxMenu.file.status === "U" }]); setCtxMenu(null); }}>
                Discard Changes
              </button>
            </>
          )}
          <div className="h-px bg-light-outline-variant my-1" />
          <button type="button" className="w-full px-3 py-1.5 text-left font-mono text-[11px] text-light-on-surface-variant hover:bg-light-surface-container-low" onClick={() => { hasBridge() && bridge().clipboard.write(ctxMenu.file.path); setCtxMenu(null); }}>
            Copy Relative Path
          </button>
        </div>
      )}
    </aside>
  );
}
