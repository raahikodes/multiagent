"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { relativeTime, shortPath } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { FileTreeNode, GitFileChange, GitState, PackageScript, SearchMatch } from "@/shared/types";

type InspectorView = "explorer" | "search" | "source" | "debug" | "extensions";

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

function fileIcon(name: string): { icon: string; cls: string } {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return { icon: "code", cls: "text-light-primary" };
  if (["json", "lock"].includes(ext)) return { icon: "data_object", cls: "text-warning" };
  if (["css", "scss", "less"].includes(ext)) return { icon: "tag", cls: "text-light-primary" };
  if (["html", "htm", "xml", "svg"].includes(ext)) return { icon: "html", cls: "text-light-tertiary" };
  if (["md", "mdx", "txt"].includes(ext)) return { icon: "description", cls: "text-light-on-surface-variant" };
  if (["yml", "yaml", "toml", "ini", "conf"].includes(ext)) return { icon: "tune", cls: "text-light-secondary" };
  if (["go", "rs", "py", "java", "rb", "php", "c", "h", "cpp", "sh", "sql"].includes(ext)) return { icon: "code", cls: "text-light-secondary" };
  if (["png", "jpg", "jpeg", "gif", "webp", "ico"].includes(ext)) return { icon: "image", cls: "text-light-tertiary" };
  return { icon: "description", cls: "text-light-on-surface-variant" };
}

function statusCls(status?: string): string {
  switch (status) {
    case "A":
    case "U":
      return "text-success";
    case "D":
      return "text-light-error";
    case "R":
    case "C":
      return "text-light-primary";
    default:
      return "text-warning";
  }
}

const statusLabel = (s?: string) => (s === "U" ? "U" : s || "M");

export function InspectorPanel() {
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const providers = useApp((s) => s.providers);
  const terminalTabs = useApp((s) => s.terminalTabs);
  const shellInfo = useApp((s) => s.shellInfo);
  const displayedTerminal = useApp((s) => s.activeTerminalId);
  const selectedEditFile = useApp((s) => s.selectedEditFile);
  const workspaceTab = useApp((s) => s.workspaceTab);
  const setView = useApp((s) => s.setView);
  const setSelectedEditFile = useApp((s) => s.setSelectedEditFile);
  const setWorkspaceTab = useApp((s) => s.setWorkspaceTab);
  const setActiveTerminal = useApp((s) => s.setActiveTerminal);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const pushToast = useApp((s) => s.pushToast);

  const project = projects.find((p) => p.id === activeProjectId);
  const directory = project?.directory || "";

  const [activeView, setActiveView] = useState<InspectorView>("source");

  /* ------------------------------ Explorer ------------------------------- */
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(new Set());

  const loadTree = useCallback(async () => {
    if (!directory || !hasBridge()) {
      setTree([]);
      return;
    }
    setTreeLoading(true);
    try {
      setTree((await bridge().files.tree(directory)) ?? []);
    } catch {
      setTree([]);
    } finally {
      setTreeLoading(false);
    }
  }, [directory]);

  useEffect(() => {
    if (activeView === "explorer") loadTree();
  }, [activeView, loadTree]);

  const openInEditor = (path: string) => {
    setSelectedEditFile(path);
    setWorkspaceTab("edit");
    setView("workspace");
  };

  const toggleDir = (path: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  /* ------------------------------- Search -------------------------------- */
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeView === "search") setTimeout(() => searchInputRef.current?.focus(), 30);
  }, [activeView]);

  useEffect(() => {
    if (activeView !== "search") return;
    const q = searchQuery.trim();
    if (!directory || !hasBridge() || q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        setSearchResults((await bridge().files.search(directory, q)) ?? []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [searchQuery, directory, activeView]);

  const groupedResults = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const m of searchResults) {
      const arr = map.get(m.path) ?? [];
      arr.push(m);
      map.set(m.path, arr);
    }
    return [...map.entries()];
  }, [searchResults]);

  /* --------------------------- Source Control ---------------------------- */
  const [git, setGit] = useState<GitState | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [commitMenu, setCommitMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; file: GitFileChange; staged: boolean } | null>(null);
  const [ctxCollapsed, setCtxCollapsed] = useState<Set<string>>(new Set());

  const refreshGit = useCallback(async () => {
    if (!directory || !hasBridge()) {
      setGit(null);
      return;
    }
    try {
      const state = await bridge().projects.gitState(directory);
      setGit(state);
    } catch {
      setGit(null);
    } finally {
      setGitLoading(false);
    }
  }, [directory]);

  useEffect(() => {
    setGitLoading(true);
    setGit(null);
    refreshGit();
  }, [refreshGit]);

  useEffect(() => {
    if (activeView !== "source" || !directory) return;
    refreshGit();
    const t = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) refreshGit();
    }, 5000);
    const onFocus = () => refreshGit();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [activeView, refreshGit, directory]);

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
    if (!directory) return;
    if (!files.length) return;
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
      } else {
        pushToast(res.error ?? "Commit failed", "error");
      }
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

  /* --------------------------- Run & Debug ------------------------------- */
  const [scripts, setScripts] = useState<PackageScript[]>([]);
  const [pkgName, setPkgName] = useState<string>("");
  useEffect(() => {
    if (activeView !== "debug" || !directory || !hasBridge()) {
      setScripts([]);
      return;
    }
    bridge()
      .projects.scripts(directory)
      .then((res) => {
        setScripts(res.scripts ?? []);
        setPkgName(res.name ?? "");
      })
      .catch(() => setScripts([]));
  }, [activeView, directory]);

  /* ----------------------------- Activity bar ---------------------------- */
  const activity: { key: InspectorView; icon: string; title: string; badge?: number }[] = [
    { key: "explorer", icon: "file_copy", title: "Explorer" },
    { key: "search", icon: "search", title: "Search" },
    { key: "source", icon: "fork_right", title: "Source Control", badge: totalChanges },
    { key: "debug", icon: "bug_report", title: "Run and Debug" },
    { key: "extensions", icon: "extension", title: "Extensions" },
  ];

  const viewTitles: Record<InspectorView, string> = {
    explorer: "Explorer",
    search: "Search",
    source: "Source Control",
    debug: "Run and Debug",
    extensions: "Extensions",
  };

  const renderGitTree = (nodes: GitTreeNode[], stagedList: boolean, depth = 0) => (
    <div className="flex flex-col">
      {nodes.map((node) => {
        if (node.type === "dir") {
          const collapsed = ctxCollapsed.has(`${stagedList ? "s" : "u"}:${node.path}`);
          const key = `${stagedList ? "s" : "u"}:${node.path}`;
          return (
            <div key={node.path}>
              <button
                type="button"
                onClick={() =>
                  setCtxCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
                className="w-full flex items-center gap-1 py-[3px] pr-2 rounded hover:bg-light-surface-container-low text-left"
                style={{ paddingLeft: 8 + depth * 12 }}
              >
                <Ms name={collapsed ? "chevron_right" : "expand_more"} className="text-[15px] text-light-on-surface-variant shrink-0" />
                <span className="font-body text-[12px] text-light-on-surface truncate">{node.name}</span>
              </button>
              {!collapsed && node.children && renderGitTree(node.children, stagedList, depth + 1)}
            </div>
          );
        }
        const fi = fileIcon(node.name);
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
            className="group flex items-center justify-between gap-1 py-[3px] pr-2 rounded hover:bg-light-surface-container-low cursor-pointer"
            style={{ paddingLeft: 8 + depth * 12 }}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Ms name={fi.icon} className={`text-[15px] shrink-0 ${fi.cls}`} />
              <span className="font-body text-[12px] text-light-on-surface truncate">{node.name}</span>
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
                    <Ms name="remove" className="text-[14px]" />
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
                      <Ms name="open_in_new" className="text-[13px]" />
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
                      <Ms name="undo" className="text-[13px]" />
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
              <span className={`font-mono text-[11px] w-4 text-center ${statusCls(node.status)}`}>{statusLabel(node.status)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );

  const fileTreeRows = (nodes: FileTreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.type === "dir") {
        const collapsed = collapsedDirs.has(node.path);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              className="w-full flex items-center gap-1 py-[3px] pr-2 rounded hover:bg-light-surface-container text-left"
              style={{ paddingLeft: 8 + depth * 12 }}
            >
              <Ms name={collapsed ? "chevron_right" : "expand_more"} className="text-[15px] text-light-on-surface-variant shrink-0" />
              <Ms name={collapsed ? "folder" : "folder_open"} className="text-[15px] text-light-primary shrink-0" />
              <span className="font-body text-[12px] text-light-on-surface truncate">{node.name}</span>
            </button>
            {!collapsed && node.children && fileTreeRows(node.children, depth + 1)}
          </div>
        );
      }
      const fi = fileIcon(node.name);
      const selected = workspaceTab === "edit" && selectedEditFile === node.path;
      return (
        <button
          key={node.path}
          type="button"
          title={node.path}
          onClick={() => openInEditor(node.path)}
          className={`w-full flex items-center gap-1.5 py-[3px] pr-2 rounded text-left ${selected ? "bg-light-surface-container text-light-on-surface" : "hover:bg-light-surface-container text-light-on-surface"}`}
          style={{ paddingLeft: 8 + depth * 12 + 16 }}
        >
          <Ms name={fi.icon} className={`text-[15px] shrink-0 ${fi.cls}`} />
          <span className="font-body text-[12px] truncate">{node.name}</span>
        </button>
      );
    });

  const projectCard = (
    <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-gutter-xs">
        <div className="flex items-center gap-gutter-xs text-light-on-surface-variant">
          <Ms name="folder_open" className="text-[15px]" />
          <span className="font-label text-label-sm uppercase tracking-wider">Project &amp; Workspace</span>
        </div>
        {directory && (
          <button type="button" title="Open workspace folder" className="text-light-on-surface-variant hover:text-light-on-surface" onClick={() => hasBridge() && bridge().shell.openPath(directory)}>
            <Ms name="open_in_new" className="text-[15px]" />
          </button>
        )}
      </div>
      {project ? (
        <>
          <div className="flex flex-col gap-0.5">
            <span className="font-title text-title-md text-light-on-surface">{project.name}</span>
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
    </section>
  );

  return (
    <aside className="w-[376px] shrink-0 border-l border-light-outline-variant bg-light-surface-container-low flex min-h-0">
      {/* Activity bar */}
      <div className="w-11 shrink-0 flex flex-col items-center py-2 gap-1 bg-light-surface-container-low border-r border-light-outline-variant">
        {activity.map((a) => {
          const active = activeView === a.key;
          return (
            <button
              key={a.key}
              type="button"
              title={a.title}
              aria-label={a.title}
              onClick={() => setActiveView(a.key)}
              className={`relative inline-flex items-center justify-center w-9 h-9 rounded transition-colors duration-state-change ease-state-change ${
                active ? "text-light-on-surface bg-light-surface-container-lowest" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-lowest"
              }`}
            >
              {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-light-primary" aria-hidden="true" />}
              <Ms name={a.icon} className="text-[21px]" filled={active} />
              {a.badge ? (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-light-error text-white text-[9.5px] leading-[15px] font-semibold text-center tabular-nums">
                  {a.badge > 99 ? "99+" : a.badge}
                </span>
              ) : null}
            </button>
          );
        })}
        <div className="flex-1" />
        <button type="button" title="Manage providers / settings" onClick={() => setView("providers")} className="inline-flex items-center justify-center w-9 h-9 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-lowest">
          <Ms name="settings" className="text-[20px]" />
        </button>
      </div>

      {/* Inspector view */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <div className="px-gutter-md py-gutter-sm flex items-center justify-between gap-2 shrink-0">
          <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">{viewTitles[activeView]}</span>
          <div className="flex items-center gap-0.5 text-light-on-surface-variant">
            {activeView === "explorer" && (
              <>
                <button type="button" title="Refresh files" onClick={loadTree} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                  <Ms name="refresh" className={`text-[16px] ${treeLoading ? "animate-spin" : ""}`} />
                </button>
                <button type="button" title="Collapse folders" onClick={() => setCollapsedDirs(new Set(tree.filter((n) => n.type === "dir").map((n) => n.path)))} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                  <Ms name="unfold_less" className="text-[16px]" />
                </button>
              </>
            )}
            {activeView === "source" && (
              <>
                <button type="button" title="Stage All Changes" disabled={!unstaged.length} onClick={() => doStage([])} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface disabled:opacity-40">
                  <Ms name="done_all" className="text-[16px]" />
                </button>
                <button type="button" title="Refresh" onClick={refreshGit} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                  <Ms name="refresh" className={`text-[16px] ${gitLoading ? "animate-spin" : ""}`} />
                </button>
                <button type="button" title="More Actions" onClick={() => setMoreMenu((v) => !v)} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                  <Ms name="more_horiz" className="text-[16px]" />
                </button>
              </>
            )}
            {activeView === "search" && searchQuery && (
              <button type="button" title="Clear search" onClick={() => setSearchQuery("")} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                <Ms name="close" className="text-[16px]" />
              </button>
            )}
          </div>
        </div>

        {/* EXPLORER */}
        {activeView === "explorer" && (
          <div className="flex-1 overflow-y-auto px-gutter-md pb-gutter-md flex flex-col gap-gutter-md">
            {projectCard}
            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Project Files
              </div>
              <div className="py-1 max-h-[360px] overflow-y-auto">
                {!directory ? (
                  <p className="px-3 py-3 font-body text-body-sm text-light-on-surface-variant">No project selected.</p>
                ) : treeLoading && tree.length === 0 ? (
                  <p className="px-3 py-3 font-body text-body-sm text-light-on-surface-variant">Loading files…</p>
                ) : tree.length === 0 ? (
                  <p className="px-3 py-3 font-body text-body-sm text-light-on-surface-variant">No files found.</p>
                ) : (
                  fileTreeRows(tree)
                )}
              </div>
            </section>
            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-gutter-xs text-light-on-surface-variant">
                <Ms name="terminal" className="text-[15px]" />
                <span className="font-label text-label-sm uppercase tracking-wider">Shell Environment</span>
              </div>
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
            </section>
          </div>
        )}

        {/* SEARCH */}
        {activeView === "search" && (
          <div className="flex-1 flex flex-col min-h-0 px-gutter-md pb-gutter-md gap-gutter-sm">
            <div className="relative">
              <Ms name="search" className="text-[16px] text-light-on-surface-variant absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={directory ? `Search in ${project?.name ?? "project"}…` : "Select a project first"}
                disabled={!directory}
                className="w-full pl-8 pr-8 py-1.5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary/30 disabled:opacity-60"
              />
              {searching && <Ms name="progress_activity" className="text-[15px] text-light-primary absolute right-2 top-1/2 -translate-y-1/2 animate-spin" />}
            </div>
            {searchQuery.trim().length >= 2 && (
              <div className="font-label text-[11px] text-light-on-surface-variant px-0.5">
                {searching ? "Searching…" : `${searchResults.length} result${searchResults.length === 1 ? "" : "s"} in ${groupedResults.length} file${groupedResults.length === 1 ? "" : "s"}`}
              </div>
            )}
            <div className="flex-1 overflow-y-auto flex flex-col gap-gutter-sm min-h-0">
              {searchQuery.trim().length < 2 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant px-0.5">
                  Type at least 2 characters to search across project files. Results open in the editor tab.
                </p>
              ) : !searching && searchResults.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant px-0.5">No matches found for “{searchQuery.trim()}”.</p>
              ) : (
                groupedResults.map(([path, items]) => {
                  const fi = fileIcon(path);
                  return (
                    <div key={path} className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden">
                      <div className="flex items-center gap-1.5 px-2 py-1 bg-light-surface-container-low border-b border-light-outline-variant">
                        <Ms name={fi.icon} className={`text-[14px] ${fi.cls}`} />
                        <span className="font-body text-[12px] font-medium text-light-on-surface truncate" title={path}>
                          {path}
                        </span>
                        <span className="ml-auto font-mono text-[11px] text-light-on-surface-variant tabular-nums">{items.length}</span>
                      </div>
                      {items.map((m) => (
                        <button
                          key={`${m.path}-${m.line}`}
                          type="button"
                          onClick={() => openInEditor(m.path)}
                          className="w-full flex items-start gap-2 px-2 py-1 text-left hover:bg-light-surface-container-low"
                        >
                          <span className="font-mono text-[11px] text-light-outline tabular-nums w-8 text-right shrink-0 pt-0.5">{m.line}</span>
                          <span className="font-mono text-[11.5px] text-light-on-surface-variant truncate">{highlightText(m.text, searchQuery.trim())}</span>
                        </button>
                      ))}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* SOURCE CONTROL */}
        {activeView === "source" && (
          <div className="flex-1 overflow-y-auto pb-gutter-md flex flex-col min-h-0">
            {!directory ? (
              <div className="px-gutter-md">
                <div className="rounded-md border border-dashed border-light-outline-variant p-5 text-center">
                  <Ms name="folder_open" className="text-[24px] text-light-outline" />
                  <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">No project selected.</p>
                  <button type="button" onClick={() => setView("projects")} className="mt-2 px-3 py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm">
                    Choose project
                  </button>
                </div>
              </div>
            ) : git && !git.isRepo ? (
              <div className="px-gutter-md">
                <div className="rounded-md border border-dashed border-light-outline-variant p-5 text-center">
                  <Ms name="fork_right" className="text-[24px] text-light-outline" />
                  <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">This folder is not a git repository.</p>
                </div>
              </div>
            ) : (
              <>
                {/* REPOSITORIES */}
                <div className="px-gutter-md">
                  <button type="button" className="flex items-center gap-1 py-1 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">
                    <Ms name="expand_more" className="text-[15px]" />
                    Repositories
                  </button>
                  <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant">
                    <Ms name="folder_open" className="text-[15px] text-light-on-surface-variant shrink-0" />
                    <span className="font-body text-[12.5px] font-medium text-light-on-surface truncate flex-1">{git?.repoName || project?.name || "repository"}</span>
                    <span className="font-mono text-[11px] text-light-on-surface-variant truncate max-w-[84px]" title={git?.upstream ?? "local branch"}>
                      {git?.branch ?? "—"}
                      {git?.dirty ? "*" : ""}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-light-on-surface-variant" title={git?.upstream ? `${git.ahead} ahead, ${git.behind} behind ${git.upstream}` : "No upstream configured"}>
                      <Ms name="sync" className="text-[13px]" />
                      <span className="font-mono text-[11px] tabular-nums">
                        {git?.ahead ?? 0}↑ {git?.behind ?? 0}↓
                      </span>
                    </span>
                    <button type="button" title="Refresh repository state" onClick={refreshGit} className="p-0.5 rounded text-light-on-surface-variant hover:bg-light-surface-container">
                      <Ms name="refresh" className={`text-[14px] ${gitLoading ? "animate-spin" : ""}`} />
                    </button>
                  </div>
                </div>

                {/* CHANGES header + commit */}
                <div className="px-gutter-md mt-gutter-sm flex items-center justify-between">
                  <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">Changes</span>
                  <span className="flex items-center gap-0.5 text-light-on-surface-variant">
                    <button type="button" title="Stage All Changes" disabled={!unstaged.length} onClick={() => doStage([])} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface disabled:opacity-35">
                      <Ms name="done_all" className="text-[15px]" />
                    </button>
                    <button type="button" title="Unstage All Changes" disabled={!staged.length} onClick={() => doUnstage([])} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface disabled:opacity-35">
                      <Ms name="remove_done" className="text-[15px]" />
                    </button>
                    <button type="button" title="Refresh" onClick={refreshGit} className="p-0.5 rounded hover:bg-light-surface-container hover:text-light-on-surface">
                      <Ms name="refresh" className={`text-[15px] ${gitLoading ? "animate-spin" : ""}`} />
                    </button>
                  </span>
                </div>

                <div className="px-gutter-md pt-gutter-xs flex flex-col gap-gutter-xs">
                  <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest focus-within:border-light-primary transition-colors">
                    <div className="relative">
                      <textarea
                        rows={2}
                        value={commitMessage}
                        onChange={(e) => setCommitMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            doCommit(false);
                          }
                        }}
                        placeholder={`Message (⌘Enter to commit on '${git?.branch ?? "main"}')`}
                        aria-label="Commit message"
                        className="w-full resize-none bg-transparent border-0 px-2 pt-1.5 pb-1 pr-8 font-body text-[12.5px] leading-[18px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-0"
                      />
                      <button
                        type="button"
                        title="Generate commit message"
                        onClick={generateMessage}
                        className="absolute top-1 right-1 p-0.5 rounded text-light-primary hover:bg-light-surface-container"
                      >
                        <Ms name="auto_awesome" className="text-[15px]" />
                      </button>
                    </div>
                    <div className="flex items-stretch border-t border-light-outline-variant relative">
                      <button
                        type="button"
                        disabled={committing || !commitMessage.trim()}
                        onClick={() => doCommit(false)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-bl-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-45 font-label text-label-lg transition-colors"
                      >
                        <Ms name={committing ? "progress_activity" : "check"} className={`text-[16px] ${committing ? "animate-spin" : ""}`} />
                        Commit
                      </button>
                      <button
                        type="button"
                        title="Commit options"
                        onClick={() => setCommitMenu((v) => !v)}
                        className="px-1.5 rounded-br-md bg-light-primary text-light-on-primary hover:bg-light-primary-container border-l border-white/30"
                      >
                        <Ms name="expand_more" className="text-[16px]" />
                      </button>
                      {commitMenu && (
                        <div className="absolute right-0 top-8 z-40 w-48 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1">
                          <button type="button" className="w-full text-left px-3 py-1.5 font-body text-[12.5px] hover:bg-light-surface-container-low" onClick={() => doCommit(false)}>
                            Commit
                          </button>
                          <button type="button" className="w-full text-left px-3 py-1.5 font-body text-[12.5px] hover:bg-light-surface-container-low" onClick={() => doCommit(true)}>
                            Stage All &amp; Commit
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* STAGED CHANGES */}
                {staged.length > 0 && (
                  <div className="px-gutter-sm mt-gutter-sm">
                    <button type="button" onClick={() => setStagedOpen((v) => !v)} className="w-full flex items-center justify-between px-1 py-1 text-light-on-surface-variant hover:text-light-on-surface">
                      <span className="flex items-center gap-1">
                        <Ms name={stagedOpen ? "expand_more" : "chevron_right"} className="text-[15px]" />
                        <span className="font-label text-label-sm uppercase tracking-wider">Staged Changes</span>
                      </span>
                      <span className="font-mono text-mono-sm px-1.5 rounded-full bg-light-surface-container text-light-on-surface tabular-nums">{staged.length}</span>
                    </button>
                    {stagedOpen && renderGitTree(stagedTree, true)}
                  </div>
                )}

                {/* CHANGES list */}
                <div className="px-gutter-sm mt-gutter-sm">
                  <button type="button" onClick={() => setChangesOpen((v) => !v)} className="w-full flex items-center justify-between px-1 py-1 text-light-on-surface-variant hover:text-light-on-surface">
                    <span className="flex items-center gap-1">
                      <Ms name={changesOpen ? "expand_more" : "chevron_right"} className="text-[15px]" />
                      <span className="font-label text-label-sm uppercase tracking-wider">Changes</span>
                    </span>
                    <span className="font-mono text-mono-sm px-1.5 rounded-full bg-light-surface-container text-light-on-surface tabular-nums">{unstaged.length}</span>
                  </button>
                  {changesOpen &&
                    (unstaged.length > 0 ? (
                      renderGitTree(unstagedTree, false)
                    ) : (
                      <p className="px-2 py-2 font-body text-[12px] text-light-on-surface-variant">{staged.length > 0 ? "No unstaged changes." : "Working tree clean — no changes to commit."}</p>
                    ))}
                </div>

                {moreMenu && (
                  <div className="mx-gutter-md mt-gutter-xs rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1 z-30">
                    <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doStage([]); }}>
                      Stage All Changes
                    </button>
                    <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doUnstage([]); }}>
                      Unstage All Changes
                    </button>
                    <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] text-light-error hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); doDiscard(unstaged.map((f) => ({ path: f.path, untracked: f.status === "U" }))); }}>
                      Discard All Changes
                    </button>
                    <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] hover:bg-light-surface-container-low" onClick={() => { setMoreMenu(false); refreshGit(); }}>
                      Refresh
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* RUN AND DEBUG */}
        {activeView === "debug" && (
          <div className="flex-1 overflow-y-auto px-gutter-md pb-gutter-md flex flex-col gap-gutter-md">
            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Run {pkgName ? `· ${pkgName}` : "Package Scripts"}
              </div>
              {scripts.length === 0 ? (
                <p className="px-3 py-3 font-body text-body-sm text-light-on-surface-variant">
                  {directory ? "No package.json scripts found in this project." : "Select a project to run scripts."}
                </p>
              ) : (
                <div className="py-1">
                  {scripts.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      title={s.command}
                      onClick={() => launchTerminal({ kind: "shell", title: `npm run ${s.name}`, command: "npm", args: ["run", s.name], cwd: directory || undefined })}
                      className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-light-surface-container-low"
                    >
                      <Ms name="play_arrow" className="text-[16px] text-success shrink-0" />
                      <span className="font-body text-[12.5px] text-light-on-surface">{s.name}</span>
                      <span className="ml-auto font-mono text-[11px] text-light-on-surface-variant truncate max-w-[150px]">{s.command}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Launch Agent CLI
              </div>
              <div className="py-1">
                {providers.filter((p) => p.installed).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={`Launch ${p.name} interactive CLI`}
                    onClick={() => launchTerminal({ kind: "agent", providerId: p.id, title: `${p.name} CLI`, command: p.resolvedPath ?? undefined, cwd: directory || undefined })}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-light-surface-container-low"
                  >
                    <Ms name="play_arrow" className="text-[16px] text-success shrink-0" />
                    <ProviderLogo id={p.id} name={p.name} className="w-4 h-4 text-light-on-surface" />
                    <span className="font-body text-[12.5px] text-light-on-surface">{p.name}</span>
                    <span className="ml-auto font-mono text-[11px] text-light-on-surface-variant">{p.version ? `v${p.version}` : ""}</span>
                  </button>
                ))}
                {providers.filter((p) => p.installed).length === 0 && <p className="px-3 py-2 font-body text-body-sm text-light-on-surface-variant">No agent CLIs detected.</p>}
              </div>
            </section>

            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-xs">
                <div className="flex items-center gap-gutter-xs text-light-on-surface-variant">
                  <Ms name="memory" className="text-[15px]" />
                  <span className="font-label text-label-sm uppercase tracking-wider">Active Processes</span>
                </div>
                <span className="font-mono text-mono-sm px-1.5 py-0.5 rounded bg-success-container text-on-success-container tabular-nums">
                  {terminalTabs.filter((t) => t.started && !t.exited).length}
                </span>
              </div>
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
                          <span className="font-mono text-mono-sm text-light-on-surface truncate">{t.title}</span>
                        </span>
                        <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">pid {t.pid ?? "—"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* EXTENSIONS */}
        {activeView === "extensions" && (
          <div className="flex-1 overflow-y-auto px-gutter-md pb-gutter-md flex flex-col gap-gutter-md">
            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Installed · {providers.filter((p) => p.installed).length}
              </div>
              <div className="p-1.5 flex flex-col gap-1">
                {providers
                  .filter((p) => p.installed)
                  .map((p) => (
                    <div key={p.id} className="flex items-start gap-2 p-1.5 rounded-md hover:bg-light-surface-container-low">
                      <span className="w-8 h-8 rounded-md bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface shrink-0">
                        <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-title text-title-md text-light-on-surface truncate">{p.name}</span>
                          {p.version && <span className="font-mono text-[10.5px] text-light-on-surface-variant">v{p.version}</span>}
                          <span className="ml-auto font-label text-[10.5px] text-success">Enabled</span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant truncate">{p.tagline}</p>
                      </div>
                      <button type="button" title="Provider settings" onClick={() => setView("providers")} className="p-1 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface shrink-0">
                        <Ms name="settings" className="text-[16px]" />
                      </button>
                    </div>
                  ))}
                {providers.filter((p) => p.installed).length === 0 && <p className="px-2 py-2 font-body text-body-sm text-light-on-surface-variant">No agent CLI extensions installed.</p>}
              </div>
            </section>

            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Available to install
              </div>
              <div className="p-1.5 flex flex-col gap-1">
                {providers
                  .filter((p) => !p.installed)
                  .map((p) => (
                    <div key={p.id} className="flex items-start gap-2 p-1.5 rounded-md hover:bg-light-surface-container-low opacity-90">
                      <span className="w-8 h-8 rounded-md bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface-variant shrink-0">
                        <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-title text-title-md text-light-on-surface truncate">{p.name}</span>
                          <span className="ml-auto font-label text-[10.5px] text-light-on-surface-variant">Not installed</span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant truncate">{p.tagline}</p>
                      </div>
                      <button type="button" title="Good first issue" onClick={() => setView("providers")} className="p-1 rounded text-light-primary hover:bg-light-surface-container shrink-0">
                        <Ms name="download" className="text-[16px]" />
                      </button>
                    </div>
                  ))}
              </div>
            </section>

            <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="px-gutter-sm py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant">
                Built-in · enabled
              </div>
              <div className="p-1.5 flex flex-col gap-1">
                {[
                  { icon: "fork_right", name: "Git & Source Control", desc: "Staging, commits and working tree diff", view: "source" as InspectorView },
                  { icon: "terminal", name: "Integrated Terminal", desc: "Real PTY terminals with tabs and split", view: "debug" as InspectorView },
                  { icon: "search", name: "File Search", desc: "Search text across project files", view: "search" as InspectorView },
                  { icon: "file_copy", name: "Explorer", desc: "Project file tree and editor integration", view: "explorer" as InspectorView },
                ].map((e) => (
                  <button key={e.name} type="button" onClick={() => setActiveView(e.view)} className="w-full flex items-center gap-2 p-1.5 rounded-md hover:bg-light-surface-container-low text-left">
                    <span className="w-8 h-8 rounded-md bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface-variant shrink-0">
                      <Ms name={e.icon} className="text-[17px]" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-title text-title-md text-light-on-surface truncate">{e.name}</span>
                      <span className="block font-body text-body-sm text-light-on-surface-variant truncate">{e.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* VS Code-style context menu */}
      {ctxMenu && (
        <div
          className="fixed z-[120] w-48 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1"
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 160) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { openInEditor(ctxMenu.file.path); setCtxMenu(null); }}>
            Open File
          </button>
          {ctxMenu.staged ? (
            <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { doUnstage([ctxMenu.file.path]); setCtxMenu(null); }}>
              Unstage Changes
            </button>
          ) : (
            <>
              <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { doStage([ctxMenu.file.path]); setCtxMenu(null); }}>
                Stage Changes
              </button>
              <button type="button" className="w-full px-3 py-1.5 text-left font-body text-[12.5px] text-light-error hover:bg-light-surface-container-low" onClick={() => { doDiscard([{ path: ctxMenu.file.path, untracked: ctxMenu.file.status === "U" }]); setCtxMenu(null); }}>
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

function highlightText(text: string, query: string) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-warning-container text-on-warning-container rounded-[2px] px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

// keep import referenced for future extension
void relativeTime;
