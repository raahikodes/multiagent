"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { bridge, hasBridge } from "@/lib/bridge";
import { shortPath } from "@/lib/format";
import { fileIcon, fileTextCls, gitRelativeTime, groupByDirectory, splitRepoPath, statusCls, statusLabel, statusTitle } from "@/lib/gitUi";
import type {
  GitBranchesResult,
  GitCommit,
  GitFileChange,
  GitIncomingOutgoing,
  GitRemote,
  GitStash,
  GitState,
  GitTag,
  Project,
} from "@/shared/types";

const PAGE_SIZE = 20;

type CommitMode = "commit" | "stageAll" | "amend" | "commitPush";

interface Props {
  directory: string;
  project: Project | null;
  projects: Project[];
  git: GitState | null;
  gitError?: string | null;
  refreshing: boolean;
  refreshGit: () => Promise<void>;
}

const sectionBadge = (tone: "warn" | "ok" | "err" | "muted" | "info") => {
  switch (tone) {
    case "warn":
      return "bg-warning-container text-on-warning-container";
    case "ok":
      return "bg-success-container text-on-success-container";
    case "err":
      return "bg-light-error-container text-light-on-error-container";
    case "info":
      return "bg-light-secondary-container text-light-on-secondary-container";
    default:
      return "bg-light-surface-container text-light-on-surface-variant";
  }
};

export function SourceControlPanel({ directory, project, projects, git, gitError, refreshing, refreshGit }: Props) {
  const pushToast = useApp((s) => s.pushToast);
  const openGitDiff = useApp((s) => s.openGitDiff);
  const openCodeFile = useApp((s) => s.openCodeFile);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const setView = useApp((s) => s.setView);
  const diffTarget = useApp((s) => s.diffTarget);
  const draft = useApp((s) => (directory ? s.gitDrafts[directory] ?? "" : ""));
  const setGitDraft = useApp((s) => s.setGitDraft);

  const [branches, setBranches] = useState<GitBranchesResult | null>(null);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [hasMoreCommits, setHasMoreCommits] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [stashes, setStashes] = useState<GitStash[]>([]);
  const [tags, setTags] = useState<GitTag[]>([]);
  const [remotes, setRemotes] = useState<GitRemote[]>([]);
  const [inOut, setInOut] = useState<GitIncomingOutgoing | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [initBusy, setInitBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [commitMenuOpen, setCommitMenuOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [repoMenuOpen, setRepoMenuOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; file: GitFileChange; staged: boolean } | null>(null);
  const [branchDialog, setBranchDialog] = useState<{ mode: "create" | "rename"; value: string; from?: string } | null>(null);
  const [stashForm, setStashForm] = useState<{ open: boolean; message: string }>({ open: false, message: "" });
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(new Set());
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    conflicts: true,
    staged: true,
    changes: true,
    commits: true,
    incoming: false,
    outgoing: false,
    stashes: false,
    branches: false,
    tags: false,
    remotes: false,
  });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const branchInputRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef(directory);
  dirRef.current = directory;

  const isRepo = Boolean(git?.isRepo);
  const staged = useMemo(() => git?.staged ?? [], [git?.staged]);
  const unstaged = useMemo(() => git?.unstaged ?? [], [git?.unstaged]);
  const conflicts = useMemo(() => git?.conflicts ?? [], [git?.conflicts]);
  const totalChanges = staged.length + unstaged.length + conflicts.length;
  const branchName = git?.branch || project?.vcs?.branch || "";

  /* ----------------------------- data loading ----------------------------- */
  const loadMeta = useCallback(async (dir: string) => {
    if (!dir || !hasBridge()) return;
    try {
      const g = bridge().git;
      const [br, hist, st, tg, rm, io] = await Promise.all([
        g.branches(dir),
        g.history(dir, { limit: PAGE_SIZE, skip: 0 }),
        g.stashes(dir),
        g.tags(dir),
        g.remotes(dir),
        g.incomingOutgoing(dir),
      ]);
      if (dirRef.current !== dir) return;
      setBranches(br ?? null);
      setCommits(hist?.commits ?? []);
      setHasMoreCommits(Boolean(hist?.hasMore));
      setStashes(st ?? []);
      setTags(tg ?? []);
      setRemotes(rm ?? []);
      setInOut(io ?? null);
    } catch {
      /* secondary metadata failures should never break source control */
    }
  }, []);

  useEffect(() => {
    setBranches(null);
    setCommits([]);
    setHasMoreCommits(false);
    setStashes([]);
    setTags([]);
    setRemotes([]);
    setInOut(null);
    setBusy(null);
    setInitBusy(false);
    setCtxMenu(null);
    setBranchMenuOpen(false);
    setCommitMenuOpen(false);
    setMoreMenuOpen(false);
    setRepoMenuOpen(false);
    setBranchDialog(null);
    setStashForm({ open: false, message: "" });
    setCollapsedDirs(new Set());
    if (directory) loadMeta(directory);
  }, [directory, loadMeta]);

  // Reload branches/history/stashes when observable repo state changes (external git cli included).
  const metaSig = [
    directory,
    git?.branch,
    git?.detached,
    git?.hasHead,
    git?.operation,
    git?.upstream,
    git?.ahead,
    git?.behind,
    git?.staged.length,
    git?.unstaged.length,
    git?.conflicts.length,
  ].join("|");
  useEffect(() => {
    if (directory) loadMeta(directory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaSig]);

  useEffect(() => {
    if (!branchDialog) return;
    const t = setTimeout(() => branchInputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [branchDialog]);

  const anyMenuOpen = commitMenuOpen || branchMenuOpen || moreMenuOpen || repoMenuOpen;
  useEffect(() => {
    if (!anyMenuOpen) return;
    const close = () => {
      setCommitMenuOpen(false);
      setBranchMenuOpen(false);
      setMoreMenuOpen(false);
      setRepoMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [anyMenuOpen]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  /* ------------------------------- helpers -------------------------------- */
  const afterChange = useCallback(async () => {
    await refreshGit();
    const dir = dirRef.current;
    if (dir) loadMeta(dir);
  }, [refreshGit, loadMeta]);

  const runAction = useCallback(
    async (label: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string } | any>, opts: { quiet?: boolean } = {}): Promise<boolean> => {
      if (!directory || !hasBridge() || busy) return false;
      setBusy(label);
      try {
        const res = await fn();
        if (res && typeof res === "object" && res.ok === false) {
          pushToast(String(res.error ?? `${label} failed`), "error");
          return false;
        }
        if (!opts.quiet && res?.message) pushToast(String(res.message), "success");
        await afterChange();
        return true;
      } catch (err: any) {
        pushToast(String(err?.message ?? err ?? `${label} failed`), "error");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [directory, busy, afterChange, pushToast],
  );

  const refreshEverything = useCallback(async () => {
    if (!directory || !hasBridge()) return;
    setBusy("refresh");
    try {
      await refreshGit();
      await loadMeta(directory);
    } finally {
      setBusy(null);
    }
  }, [directory, refreshGit, loadMeta]);

  const toggleSection = (id: string) => setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));

  const initGit = async () => {
    if (!directory || initBusy || busy !== null || !hasBridge()) return;
    const okConfirm = window.confirm(
      "Initialize a new Git repository in this folder?\n\nThis creates a .git directory so changes can be tracked. No files are modified or committed.",
    );
    if (!okConfirm) return;
    setInitBusy(true);
    try {
      const res = await bridge().git.init(directory);
      if (!res.ok) {
        pushToast(res.error ?? "Could not initialize Git repository", "error");
        return;
      }
      pushToast(res.message ?? "Initialized empty Git repository", "success");
      await afterChange();
    } catch (err: any) {
      pushToast(String(err?.message ?? err), "error");
    } finally {
      setInitBusy(false);
    }
  };

  const toggleDir = (key: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /* ----------------------------- file actions ----------------------------- */
  const stageFiles = (paths: string[]) => runAction("stage", () => bridge().git.stage(directory, paths));
  const unstageFiles = (paths: string[]) => runAction("unstage", () => bridge().git.unstage(directory, paths));

  const discardFiles = async (files: { path: string; untracked?: boolean }[]) => {
    if (!directory || !files.length) return;
    const label = files.length === 1 ? files[0].path : `${files.length} files`;
    const untrackedNote = files.some((f) => f.untracked) ? " Untracked files will be deleted." : "";
    const okConfirm = window.confirm(
      `Discard ${files.length === 1 ? `changes in ${label}` : `all unstaged changes in ${label}`}?${untrackedNote} This cannot be undone.`,
    );
    if (!okConfirm) return;
    await runAction("discard", () => bridge().git.discard(directory, files));
  };

  const discardAll = async () => {
    if (!directory || !totalChanges) return;
    const okConfirm = window.confirm(
      "Discard ALL changes in this repository?\n\nThis resets staged and unstaged edits and deletes untracked files. It cannot be undone.",
    );
    if (!okConfirm) return;
    await runAction("discardAll", () => bridge().git.discardAll(directory, true));
  };

  const openDiff = (change: GitFileChange, stagedList: boolean) => {
    openGitDiff({ mode: stagedList ? "staged" : "unstaged", path: change.path });
  };

  const openConflictDiff = (change: GitFileChange) => {
    openGitDiff({ mode: "working", path: change.path });
  };

  const resolve = async (change: GitFileChange, strategy: "ours" | "theirs" | "mark") => {
    if (!directory) return;
    if (strategy !== "mark") {
      const label = strategy === "ours" ? "current (ours)" : "incoming (theirs)";
      if (!window.confirm(`Accept ${label} version of ${change.path}?\n\nThis overwrites the conflicted working copy of the file.`)) return;
    }
    await runAction("resolve", () => bridge().git.resolveConflict(directory, change.path, strategy));
  };

  /* ------------------------------ commit flow ----------------------------- */
  const doCommit = async (mode: CommitMode) => {
    if (!directory || committing || !hasBridge()) return;
    setCommitMenuOpen(false);
    const message = draft.trim();
    if (!message) {
      pushToast("Enter a commit message first", "info");
      textareaRef.current?.focus();
      return;
    }
    if (mode === "commit" && staged.length === 0) {
      pushToast(staged.length === 0 && unstaged.length > 0 ? "No staged changes. Stage files first, or choose Stage All & Commit from the dropdown." : "Nothing to commit — working tree is clean.", "info");
      return;
    }
    if (mode === "amend" && !git?.hasHead) {
      pushToast("There is no commit to amend yet.", "info");
      return;
    }
    setCommitting(true);
    try {
      const opts = mode === "stageAll" ? { stageAll: true } : mode === "amend" ? { amend: true } : {};
      const res = await bridge().git.commit(directory, message, opts);
      if (!res.ok) {
        pushToast(res.error ?? "Commit failed", "error");
        return;
      }
      pushToast(res.message ?? "Committed", "success");
      setGitDraft(directory, "");
      if (mode === "commitPush") {
        const pushed = await bridge().git.push(directory);
        if (!pushed.ok) pushToast(`Committed locally, but push failed: ${pushed.error}`, "error");
        else pushToast(pushed.message ?? "Pushed commits", "success");
      }
      await afterChange();
    } catch (err: any) {
      pushToast(String(err?.message ?? err), "error");
    } finally {
      setCommitting(false);
    }
  };

  const generateMessage = async () => {
    if (!directory || generating || !hasBridge()) return;
    setGenerating(true);
    try {
      const res = await bridge().git.generateMessage(directory, "staged");
      if (!res.ok || !res.message) {
        pushToast(res.error ?? "Could not generate a commit message", "info");
        return;
      }
      setGitDraft(directory, res.message);
      textareaRef.current?.focus();
    } catch (err: any) {
      pushToast(String(err?.message ?? err), "error");
    } finally {
      setGenerating(false);
    }
  };

  /* ------------------------------ branches -------------------------------- */
  const switchToBranch = async (name: string) => {
    setBranchMenuOpen(false);
    await runAction("switchBranch", () => bridge().git.switchBranch(directory, name));
  };

  const submitBranchDialog = async () => {
    if (!directory || !branchDialog) return;
    const value = branchDialog.value.trim();
    if (!value) {
      pushToast("Enter a branch name", "info");
      return;
    }
    if (branchDialog.mode === "create") {
      const ok = await runAction("createBranch", () => bridge().git.createBranch(directory, value, true));
      if (ok) setBranchDialog(null);
    } else {
      const from = branchDialog.from || git?.branch || "";
      const ok = await runAction("renameBranch", () => bridge().git.renameBranch(directory, from, value));
      if (ok) setBranchDialog(null);
    }
  };

  const deleteBranchFlow = async (name: string) => {
    if (!directory || busy) return;
    if (!window.confirm(`Delete branch "${name}"?\n\nThis cannot be undone.`)) return;
    setBranchMenuOpen(false);
    setBusy("deleteBranch");
    try {
      let res = await bridge().git.deleteBranch(directory, name, false);
      if (!res.ok && /not fully merged/i.test(res.error ?? "")) {
        if (window.confirm(`Branch "${name}" has unmerged commits.\n\nForce delete it anyway? Unmerged commits will be lost.`)) {
          res = await bridge().git.deleteBranch(directory, name, true);
        } else {
          return;
        }
      }
      if (!res.ok) {
        pushToast(res.error ?? "Could not delete branch", "error");
        return;
      }
      pushToast(res.message ?? `Deleted ${name}`, "success");
      await afterChange();
    } catch (err: any) {
      pushToast(String(err?.message ?? err), "error");
    } finally {
      setBusy(null);
    }
  };

  /* --------------------------- remote operations --------------------------- */
  const fetchRemote = () => runAction("fetch", () => bridge().git.fetch(directory));
  const pullRemote = () => runAction("pull", () => bridge().git.pull(directory));
  const pushRemote = () => runAction("push", () => bridge().git.push(directory));
  const syncRemote = () => runAction("sync", () => bridge().git.sync(directory));

  /* -------------------------------- stash ---------------------------------- */
  const submitStash = async () => {
    const msg = stashForm.message.trim();
    setStashForm({ open: false, message: "" });
    await runAction("stash", () => bridge().git.stashPush(directory, msg || undefined, true));
  };
  const applyStash = (s: GitStash, pop: boolean) => runAction(pop ? "stashPop" : "stashApply", () => bridge().git.stashApply(directory, s.ref, pop));
  const dropStash = async (s: GitStash) => {
    if (!window.confirm(`Drop ${s.ref}?\n\nThis permanently removes the stash entry.`)) return;
    await runAction("stashDrop", () => bridge().git.stashDrop(directory, s.ref));
  };

  const loadOlderCommits = async () => {
    if (!directory || historyLoading || !hasBridge()) return;
    setHistoryLoading(true);
    try {
      const res = await bridge().git.history(directory, { limit: PAGE_SIZE, skip: commits.length });
      if (dirRef.current === directory) {
        setCommits((prev) => {
          const seen = new Set(prev.map((c) => c.hash));
          return [...prev, ...(res.commits ?? []).filter((c: GitCommit) => !seen.has(c.hash))];
        });
        setHasMoreCommits(Boolean(res.hasMore));
      }
    } catch {
      /* ignore */
    } finally {
      setHistoryLoading(false);
    }
  };

  const openCommit = (commit: GitCommit) => {
    setCommitMenuOpen(false);
    openGitDiff({ mode: "commit", commit: commit.hash });
  };

  /* ------------------------------- rendering ------------------------------- */
  if (!directory) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center">
        <Ms name="folder" className="text-[28px] text-light-outline" />
        <p className="font-body text-body-sm text-light-on-surface-variant">No project selected. Choose a project to inspect its folder or repository.</p>
        <button type="button" onClick={() => setView("projects")} className="mt-1 px-3 py-1.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-sm">
          Choose project
        </button>
      </div>
    );
  }

  if (!git && !gitError) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
        <Ms name="progress_activity" className="text-[16px] animate-spin" /> Reading folder…
      </div>
    );
  }

  if (gitError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2.5 p-6 text-center">
        <Ms name="error" className="text-[26px] text-light-outline" />
        <p className="font-title text-title-sm text-light-on-surface truncate max-w-full">{project?.name || shortPath(directory)}</p>
        <p className="font-body text-body-sm text-light-on-surface-variant break-words whitespace-pre-wrap">{gitError}</p>
        <span className="font-mono text-[11px] text-light-outline break-all">{shortPath(directory)}</span>
        <div className="flex items-center gap-1.5 mt-1">
          <button type="button" onClick={() => bridge().shell.openPath(directory)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm">
            <Ms name="open_in_new" className="text-[13px]" /> Open Folder
          </button>
          <button type="button" onClick={refreshEverything} disabled={busy !== null} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-45 font-label text-label-sm">
            <Ms name="refresh" className={`text-[13px] ${busy === "refresh" ? "animate-spin" : ""}`} /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (git && !git.isRepo) {
    return (
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3 pt-2.5 pb-2 border-b border-light-outline-variant flex items-center justify-between gap-2 shrink-0">
          <span className="font-label text-[11px] uppercase tracking-[0.08em] text-light-on-surface">Source Control</span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-[10.5px] shrink-0">
            <Ms name="folder" className="text-[11px]" /> Folder
          </span>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="w-11 h-11 rounded-xl bg-light-surface-container flex items-center justify-center">
            <Ms name="folder" className="text-[22px] text-light-on-surface-variant" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-title text-title-sm text-light-on-surface truncate max-w-full">{project?.name || shortPath(directory)}</p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              This project is a local folder. Version control is optional — initialize Git only if you want change tracking, commits and history.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <button
              type="button"
              onClick={() => bridge().shell.openPath(directory)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
            >
              <Ms name="open_in_new" className="text-[14px]" /> Open Folder
            </button>
            <button
              type="button"
              onClick={initGit}
              disabled={initBusy || busy !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-45 font-label text-label-sm"
            >
              <Ms name={initBusy ? "progress_activity" : "folder_git"} className={`text-[14px] ${initBusy ? "animate-spin" : ""}`} />
              Initialize Git
            </button>
          </div>
          <span className="font-mono text-[11px] text-light-outline break-all max-w-full">{shortPath(directory)}</span>
        </div>
      </div>
    );
  }

  const state = git as GitState;
  const headerBusy = (labels: string[]) => busy !== null && labels.includes(busy);
  const syncSpinning = busy === "sync" || busy === "fetch" || busy === "pull" || busy === "push";

  const renderSectionHeader = (
    id: string,
    title: string,
    count: number | null,
    tone: "warn" | "ok" | "err" | "muted" | "info",
    opts: { uppercase?: boolean; actions?: React.ReactNode } = {},
  ) => {
    const open = openSections[id] !== false && openSections[id] === true;
    return (
      <div className="flex items-center gap-1 pr-1.5 hover:bg-light-surface-container-low/60">
        <button type="button" onClick={() => toggleSection(id)} className="flex-1 min-w-0 flex items-center gap-1 pl-2 pr-1 py-1.5 text-left" aria-expanded={open}>
          <Ms name={open ? "expand_more" : "chevron_right"} className="text-[14px] text-light-on-surface-variant shrink-0" />
          <span className={`font-label text-light-on-surface truncate ${opts.uppercase ? "text-[11px] uppercase tracking-wide" : "text-[13px]"}`}>{title}</span>
          {count !== null && (
            <span className={`ml-0.5 font-mono text-[10.5px] leading-4 px-1.5 rounded-full tabular-nums ${sectionBadge(tone)}`}>{count}</span>
          )}
        </button>
        {opts.actions && <div className="flex items-center gap-0.5 shrink-0">{opts.actions}</div>}
      </div>
    );
  };

  const iconAction = (icon: string, title: string, onClick: () => void, opts: { disabled?: boolean; danger?: boolean; spinning?: boolean; active?: boolean } = {}) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={opts.disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`inline-flex items-center justify-center w-5 h-5 rounded transition-colors ${
        opts.danger
          ? "text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container disabled:opacity-30"
          : opts.active
            ? "text-brand bg-light-surface-container"
            : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container disabled:opacity-30"
      }`}
    >
      <Ms name={icon} className={`text-[14px] ${opts.spinning ? "animate-spin" : ""}`} />
    </button>
  );

  const renderFileRows = (files: GitFileChange[], stagedList: boolean) => {
    const groups = groupByDirectory(files);
    return (
      <div className="flex flex-col pb-1">
        {groups.map((group) => {
          const dirKey = `${stagedList ? "s" : "u"}:${group.dir}`;
          const dirCollapsed = collapsedDirs.has(dirKey);
          return (
            <div key={dirKey || "root"} className="flex flex-col">
              {group.dir && (
                <button
                  type="button"
                  onClick={() => toggleDir(dirKey)}
                  className="flex items-center gap-0.5 pl-2 pr-2 pt-1 pb-0.5 text-left text-light-on-surface-variant hover:text-light-on-surface"
                  title={group.dir}
                >
                  <Ms name={dirCollapsed ? "chevron_right" : "expand_more"} className="text-[12px] shrink-0" />
                  <span className="font-mono text-[10.5px] truncate flex-1">{group.dir}</span>
                  <span className="font-mono text-[10px] opacity-70 tabular-nums">{group.files.length}</span>
                </button>
              )}
              {!dirCollapsed &&
                group.files.map((f) => {
                  const { name } = splitRepoPath(f.path);
                  const selected =
                    diffTarget?.path === f.path && (stagedList ? diffTarget.mode === "staged" : diffTarget.mode === "unstaged");
                  return (
                    <div
                      key={`${stagedList ? "s" : "u"}:${f.path}`}
                      role="button"
                      tabIndex={0}
                      title={f.path}
                      onClick={() => openDiff(f, stagedList)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") openDiff(f, stagedList);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setCtxMenu({ x: e.clientX, y: e.clientY, file: f, staged: stagedList });
                      }}
                      className={`group flex items-center gap-1.5 pl-3 pr-2 py-[4.5px] cursor-pointer transition-colors ${
                        selected ? "bg-light-surface-container" : "hover:bg-light-surface-container-low"
                      }`}
                    >
                      <Ms name={fileIcon(name)} className={`text-[13px] shrink-0 ${fileTextCls(name)}`} />
                      <span className="flex-1 min-w-0 font-body text-[13px] leading-[17px] text-light-on-surface truncate">
                        {group.dir ? name : f.path}
                      </span>
                      <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                        {stagedList ? (
                          iconAction("remove", "Unstage Changes", () => unstageFiles([f.path]), { disabled: busy !== null })
                        ) : (
                          <>
                            <button
                              type="button"
                              title="Open File"
                              aria-label="Open File"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCodeFile(f.path);
                              }}
                              className="inline-flex items-center justify-center w-5 h-5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                            >
                              <Ms name="open_in_new" className="text-[13px]" />
                            </button>
                            {iconAction("undo", "Discard Changes", () => discardFiles([{ path: f.path, untracked: f.status === "U" || f.status === "?" }]), {
                              disabled: busy !== null,
                              danger: true,
                            })}
                            {iconAction("add", "Stage Changes", () => stageFiles([f.path]), { disabled: busy !== null })}
                          </>
                        )}
                      </span>
                      <span className={`w-3.5 text-center font-mono text-[11px] font-medium shrink-0 ${statusCls(f.status)}`} title={statusTitle(f.status)}>
                        {statusLabel(f.status)}
                      </span>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
    );
  };

  const renderCommitList = (list: GitCommit[]) => (
    <div className="flex flex-col pb-1">
      {list.map((c) => {
        const selected = diffTarget?.mode === "commit" && diffTarget.commit === c.hash;
        return (
          <button
            key={c.hash}
            type="button"
            onClick={() => openCommit(c)}
            title={`${c.subject}\n${c.author} · ${c.shortHash}`}
            className={`group flex items-start gap-2 pl-3 pr-2 py-1.5 text-left transition-colors ${selected ? "bg-light-surface-container" : "hover:bg-light-surface-container-low"}`}
          >
            <Ms name="commit" className="text-[14px] text-brand shrink-0 mt-[2px]" />
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span className="font-body text-[13px] leading-[17px] text-light-on-surface truncate">{c.subject}</span>
              <span className="font-body text-[11px] text-light-on-surface-variant truncate">
                {c.author} · {gitRelativeTime(c.date) || "unknown date"}
              </span>
            </span>
            <span className="font-mono text-[10.5px] text-light-on-surface-variant shrink-0 mt-[2px] group-hover:text-light-on-surface">{c.shortHash}</span>
          </button>
        );
      })}
    </div>
  );

  const renderCommitMiniList = (list: GitCommit[], emptyLabel: string) =>
    list.length === 0 ? (
      <p className="px-3 pb-2 pt-0.5 font-body text-[12px] text-light-on-surface-variant">{emptyLabel}</p>
    ) : (
      <div className="flex flex-col pb-1">
        {list.map((c) => (
          <button
            key={c.hash}
            type="button"
            onClick={() => openCommit(c)}
            title={c.subject}
            className={`flex items-center gap-2 pl-4 pr-2 py-1 text-left hover:bg-light-surface-container-low ${
              diffTarget?.mode === "commit" && diffTarget.commit === c.hash ? "bg-light-surface-container" : ""
            }`}
          >
            <span className="font-body text-[12px] text-light-on-surface truncate flex-1">{c.subject}</span>
            <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">{c.shortHash}</span>
          </button>
        ))}
      </div>
    );

  const localBranches = branches?.local ?? [];
  const remoteBranches = branches?.remote ?? [];

  return (
    <div className="flex-1 flex flex-col min-h-0 relative">
      {/* Top scroll area */}
      <div className="flex-1 overflow-y-auto min-h-0 pb-2">
        {/* Header */}
        <div className="px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-1">
          <span className="font-label text-[11px] uppercase tracking-[0.08em] text-light-on-surface">Source Control</span>
          <div className="relative flex items-center gap-0.5">
            {iconAction("refresh", "Refresh repository status", refreshEverything, { spinning: busy === "refresh" || refreshing, disabled: busy !== null && busy !== "refresh" })}
            {iconAction("cloud_download", "Fetch remote changes", fetchRemote, { disabled: busy !== null, spinning: busy === "fetch" })}
            {iconAction("pull", "Pull changes", pullRemote, { disabled: busy !== null, spinning: busy === "pull" })}
            {iconAction("push", "Push commits", pushRemote, { disabled: busy !== null, spinning: busy === "push" })}
            {iconAction("sync_alt", "Synchronize changes (fetch, pull, push)", syncRemote, { disabled: busy !== null, spinning: busy === "sync" })}
            <div className="relative">
              <button
                type="button"
                title="More Actions"
                aria-label="More Actions"
                aria-expanded={moreMenuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreMenuOpen((v) => !v);
                  setBranchMenuOpen(false);
                  setCommitMenuOpen(false);
                }}
                className="inline-flex items-center justify-center w-5 h-5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container transition-colors"
              >
                <Ms name="more_horiz" className="text-[15px]" />
              </button>
              {moreMenuOpen && (
                <div className="absolute right-0 top-6 z-50 w-52 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1" onClick={(e) => e.stopPropagation()}>
                  {[
                    { label: "Pull", icon: "pull", run: pullRemote, disabled: busy !== null },
                    { label: "Push", icon: "push", run: pushRemote, disabled: busy !== null },
                    { label: "Fetch", icon: "cloud_download", run: fetchRemote, disabled: busy !== null },
                    { label: "Sync", icon: "sync_alt", run: syncRemote, disabled: busy !== null },
                  ].map((it) => (
                    <button key={it.label} type="button" disabled={it.disabled} onClick={() => { setMoreMenuOpen(false); it.run(); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                      <Ms name={it.icon} className="text-[14px] text-light-on-surface-variant" /> {it.label}
                    </button>
                  ))}
                  <div className="h-px bg-light-outline-variant my-1" />
                  <button type="button" disabled={!unstaged.length || busy !== null} onClick={() => { setMoreMenuOpen(false); stageFiles([]); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                    <Ms name="done_all" className="text-[14px] text-light-on-surface-variant" /> Stage All Changes
                  </button>
                  <button type="button" disabled={!staged.length || busy !== null} onClick={() => { setMoreMenuOpen(false); unstageFiles([]); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                    <Ms name="remove_done" className="text-[14px] text-light-on-surface-variant" /> Unstage All Changes
                  </button>
                  <button type="button" disabled={!totalChanges || busy !== null} onClick={() => { setMoreMenuOpen(false); discardAll(); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-error hover:bg-light-error-container/50 disabled:opacity-40">
                    <Ms name="delete_sweep" className="text-[14px]" /> Discard All Changes
                  </button>
                  <div className="h-px bg-light-outline-variant my-1" />
                  <button type="button" disabled={busy !== null} onClick={() => { setMoreMenuOpen(false); setStashForm({ open: true, message: "" }); setOpenSections((p) => ({ ...p, stashes: true })); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                    <Ms name="archive" className="text-[14px] text-light-on-surface-variant" /> Stash Changes…
                  </button>
                  <button type="button" onClick={() => { setMoreMenuOpen(false); setBranchDialog({ mode: "create", value: "" }); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                    <Ms name="add" className="text-[14px] text-light-on-surface-variant" /> Create Branch…
                  </button>
                  <div className="h-px bg-light-outline-variant my-1" />
                  <button type="button" onClick={() => { setMoreMenuOpen(false); bridge().shell.openPath(directory); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                    <Ms name="folder_open" className="text-[14px] text-light-on-surface-variant" /> Open Repository Folder
                  </button>
                  <button type="button" onClick={() => { setMoreMenuOpen(false); bridge().clipboard.write(directory); pushToast("Copied repository path", "info"); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                    <Ms name="content_copy" className="text-[14px] text-light-on-surface-variant" /> Copy Repository Path
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Repo row */}
        <div className="px-3 pb-1 relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (projects.length > 1) {
                setRepoMenuOpen((v) => !v);
                setBranchMenuOpen(false);
                setCommitMenuOpen(false);
              }
            }}
            title={`${state.repoName || project?.name || "repository"} — ${shortPath(state.repoRoot || directory)}`}
            className={`w-full flex items-center gap-2 py-1 rounded text-left ${projects.length > 1 ? "hover:bg-light-surface-container-low px-1 -mx-1" : ""}`}
          >
            <Ms name="folder_git" className="text-[16px] text-brand shrink-0" />
            <span className="font-label text-[14px] text-light-on-surface truncate flex-1">{state.repoName || project?.name || "repository"}</span>
            {state.operation && (
              <span className="px-1.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-[10px] shrink-0">{state.operation}</span>
            )}
            {projects.length > 1 && <Ms name="expand_more" className="text-[14px] text-light-on-surface-variant shrink-0" />}
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px] shrink-0">Git</span>
          </button>
          {repoMenuOpen && projects.length > 1 && (
            <div className="absolute left-2 right-2 top-8 z-50 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1 max-h-64 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="px-3 py-1 font-label text-[10px] uppercase tracking-wide text-light-on-surface-variant">Repositories</div>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setRepoMenuOpen(false);
                    setActiveProject(p.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-light-surface-container-low"
                >
                  <Ms name={p.id === project?.id ? "check" : "folder"} className={`text-[13px] shrink-0 ${p.id === project?.id ? "text-brand" : "text-light-on-surface-variant"}`} />
                  <span className="flex flex-col min-w-0">
                    <span className="font-body text-[13px] text-light-on-surface truncate">{p.name}</span>
                    <span className="font-mono text-[10px] text-light-on-surface-variant truncate">{shortPath(p.directory)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Current branch row */}
        <div className="px-3 pb-2 relative">
          <div className="flex items-center justify-between gap-2">
            <span className="font-body text-[12.5px] text-light-on-surface-variant shrink-0">Current branch</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setBranchMenuOpen((v) => !v);
                setCommitMenuOpen(false);
                setRepoMenuOpen(false);
              }}
              disabled={!isRepo}
              aria-label="Switch branch"
              title={git?.upstream ? `${branchName} → ${git.upstream} (${git.ahead} ahead, ${git.behind} behind)` : "Switch or create a branch"}
              className="inline-flex items-center gap-1 min-w-0 px-1.5 py-0.5 -mr-1 rounded text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-50"
            >
              <Ms name="fork_right" className="text-[14px] text-brand shrink-0" />
              <span className="font-body text-[13px] truncate max-w-[150px]">
                {branchName || "no branch"}
                {git?.detached ? " (detached)" : ""}
              </span>
              <Ms name="expand_more" className="text-[13px] text-light-on-surface-variant shrink-0" />
            </button>
          </div>
          {branchMenuOpen && (
            <div
              className="absolute right-2 top-7 z-50 w-64 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1 max-h-80 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-3 py-1 font-label text-[10px] uppercase tracking-wide text-light-on-surface-variant">Switch branch</div>
              {localBranches.length === 0 && <div className="px-3 py-1.5 font-body text-[12px] text-light-on-surface-variant">No local branches yet.</div>}
              {localBranches.map((b) => (
                <div key={b.name} className="group flex items-center hover:bg-light-surface-container-low">
                  <button
                    type="button"
                    disabled={b.current || busy !== null}
                    onClick={() => switchToBranch(b.name)}
                    title={b.subject || b.name}
                    className="flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 text-left disabled:cursor-default"
                  >
                    <Ms name={b.current ? "check" : "fork_right"} className={`text-[13px] shrink-0 ${b.current ? "text-brand" : "text-light-on-surface-variant"}`} />
                    <span className="font-body text-[13px] text-light-on-surface truncate flex-1">{b.name}</span>
                    {(b.ahead > 0 || b.behind > 0) && (
                      <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">
                        {b.ahead > 0 ? `↑${b.ahead}` : ""}
                        {b.behind > 0 ? ` ↓${b.behind}` : ""}
                      </span>
                    )}
                  </button>
                  {!b.current && (
                    <button
                      type="button"
                      title={`Delete branch ${b.name}`}
                      onClick={() => deleteBranchFlow(b.name)}
                      className="hidden group-hover:inline-flex items-center justify-center w-6 h-6 mr-1 rounded text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container"
                    >
                      <Ms name="delete" className="text-[13px]" />
                    </button>
                  )}
                </div>
              ))}
              {remoteBranches.length > 0 && (
                <>
                  <div className="px-3 pt-1.5 pb-1 font-label text-[10px] uppercase tracking-wide text-light-on-surface-variant border-t border-light-outline-variant mt-1">Remote branches</div>
                  {remoteBranches.slice(0, 30).map((b) => (
                    <button
                      key={b.name}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => switchToBranch(b.name)}
                      title={`Checkout ${b.name}`}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-light-surface-container-low disabled:opacity-50"
                    >
                      <Ms name="cloud" className="text-[13px] text-light-on-surface-variant shrink-0" />
                      <span className="font-body text-[13px] text-light-on-surface truncate flex-1">{b.name}</span>
                    </button>
                  ))}
                </>
              )}
              <div className="h-px bg-light-outline-variant my-1" />
              <button type="button" onClick={() => { setBranchMenuOpen(false); setBranchDialog({ mode: "create", value: "" }); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                <Ms name="add" className="text-[14px] text-light-on-surface-variant" /> Create new branch…
              </button>
              {!git?.detached && branchName && (
                <button type="button" onClick={() => { setBranchMenuOpen(false); setBranchDialog({ mode: "rename", from: branchName, value: branchName }); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                  <Ms name="edit" className="text-[14px] text-light-on-surface-variant" /> Rename current branch…
                </button>
              )}
              {!git?.detached && branchName && (
                <button type="button" onClick={() => { setBranchMenuOpen(false); deleteBranchFlow(branchName); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-error hover:bg-light-error-container/50">
                  <Ms name="delete" className="text-[14px]" /> Delete current branch…
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant" />

        {/* Commit section */}
        <div className="px-3 pt-3 pb-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label htmlFor="sc-commit-message" className="font-label text-[10.5px] uppercase tracking-[0.08em] text-light-on-surface-variant">
              Commit Message
            </label>
            <button
              type="button"
              title="Generate commit message from staged changes"
              aria-label="Generate commit message"
              disabled={generating || busy !== null || staged.length === 0}
              onClick={generateMessage}
              className="inline-flex items-center gap-1 px-1 py-0.5 rounded text-[11px] font-label text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40"
            >
              <Ms name={generating ? "progress_activity" : "auto_awesome"} className={`text-[13px] ${generating ? "animate-spin" : ""}`} />
              Generate
            </button>
          </div>
          <textarea
            id="sc-commit-message"
            ref={textareaRef}
            rows={2}
            value={draft}
            onChange={(e) => setGitDraft(directory, e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                doCommit("commit");
              }
            }}
            placeholder="Describe your changes..."
            aria-label="Commit message"
            spellCheck={false}
            className="w-full resize-none rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-2 font-body text-[13px] leading-[18px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
          />
          <div className="relative flex items-stretch rounded-md overflow-visible">
            <button
              type="button"
              id="sc-commit-button"
              disabled={committing || (!staged.length && !unstaged.length && !conflicts.length)}
              onClick={() => doCommit("commit")}
              title="Commit staged changes (⌘⏎)"
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-l-md bg-brand text-white hover:opacity-90 disabled:opacity-45 font-label text-[13px] transition-opacity"
            >
              <Ms name={committing ? "progress_activity" : "check"} className={`text-[15px] ${committing ? "animate-spin" : ""}`} />
              Commit
            </button>
            <button
              type="button"
              title="Commit options"
              aria-label="Commit options"
              aria-expanded={commitMenuOpen}
              onClick={(e) => {
                e.stopPropagation();
                setCommitMenuOpen((v) => !v);
                setBranchMenuOpen(false);
                setRepoMenuOpen(false);
              }}
              className="w-8 inline-flex items-center justify-center rounded-r-md bg-brand text-white hover:opacity-90 border-l border-white/25"
            >
              <Ms name="expand_more" className="text-[15px]" />
            </button>
            {commitMenuOpen && (
              <div className="absolute right-0 top-10 z-50 w-56 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1" onClick={(e) => e.stopPropagation()}>
                <button type="button" onClick={() => doCommit("commit")} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                  <Ms name="check" className="text-[14px] text-light-on-surface-variant" /> Commit
                  <span className="ml-auto font-mono text-[10px] text-light-on-surface-variant">⌘⏎</span>
                </button>
                <button type="button" onClick={() => doCommit("stageAll")} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                  <Ms name="done_all" className="text-[14px] text-light-on-surface-variant" /> Stage All &amp; Commit
                </button>
                <button type="button" onClick={() => doCommit("commitPush")} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low">
                  <Ms name="cloud_upload" className="text-[14px] text-light-on-surface-variant" /> Commit &amp; Push
                </button>
                <button type="button" onClick={() => doCommit("amend")} disabled={!state.hasHead} className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                  <Ms name="edit_note" className="text-[14px] text-light-on-surface-variant" /> Amend Last Commit
                </button>
              </div>
            )}
          </div>
          {draft.trim() && staged.length === 0 && unstaged.length > 0 && (
            <p className="font-body text-[11px] leading-snug text-light-on-surface-variant">No staged changes — stage files first, or use the dropdown to stage all &amp; commit.</p>
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant" />

        {/* Merge conflicts */}
        {conflicts.length > 0 && (
          <div className="flex flex-col">
            {renderSectionHeader("conflicts", "Merge Conflicts", conflicts.length, "err", { uppercase: true })}
            {openSections.conflicts && (
              <div className="flex flex-col pb-1">
                {conflicts.map((f) => (
                  <div key={f.path} className="flex flex-col px-3 py-1.5 bg-light-error-container/25 border-y border-light-outline-variant/60">
                    <button type="button" onClick={() => openConflictDiff(f)} title={f.path} className="flex items-center gap-1.5 text-left">
                      <Ms name="warning" className="text-[13px] text-light-error shrink-0" />
                      <span className="font-body text-[13px] text-light-on-surface truncate flex-1">{f.path}</span>
                      <span className={`font-mono text-[11px] ${statusCls("C")}`}>C</span>
                    </button>
                    <div className="flex items-center gap-1 mt-1 pl-[19px]">
                      <button type="button" disabled={busy !== null} onClick={() => resolve(f, "ours")} title="Accept current (ours) version — overwrites the working copy" className="px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-[10.5px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                        Accept Current
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => resolve(f, "theirs")} title="Accept incoming (theirs) version — overwrites the working copy" className="px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-[10.5px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                        Accept Incoming
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => resolve(f, "mark")} title="Mark as resolved (stages the working copy as-is)" className="px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-[10.5px] text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40">
                        Mark Resolved
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Staged Changes */}
        <div className="flex flex-col">
          {renderSectionHeader("staged", "Staged Changes", staged.length, "ok", {
            actions: (
              <>
                {iconAction("remove_done", "Unstage All Changes", () => unstageFiles([]), { disabled: !staged.length || busy !== null })}
              </>
            ),
          })}
          {openSections.staged && (
            staged.length ? (
              renderFileRows(staged, true)
            ) : (
              <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No staged changes.</p>
            )
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Changes */}
        <div className="flex flex-col">
          {renderSectionHeader("changes", "Changes", unstaged.length, "warn", {
            actions: (
              <>
                {iconAction("done_all", "Stage All Changes", () => stageFiles([]), { disabled: !unstaged.length || busy !== null })}
                {iconAction("delete_sweep", "Discard All Changes", discardAll, { disabled: !unstaged.length || busy !== null, danger: true })}
              </>
            ),
          })}
          {openSections.changes && (
            unstaged.length ? (
              renderFileRows(unstaged, false)
            ) : (
              <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">
                {staged.length || conflicts.length ? "No unstaged changes." : "Working tree clean — no changes to commit."}
              </p>
            )
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Commits */}
        <div className="flex flex-col">
          {renderSectionHeader("commits", "Commits", null, "muted", { uppercase: true })}
          {openSections.commits && (
            commits.length ? (
              <>
                {renderCommitList(commits)}
                {hasMoreCommits && (
                  <button
                    type="button"
                    onClick={loadOlderCommits}
                    disabled={historyLoading}
                    className="mx-3 mt-0.5 mb-1 inline-flex items-center justify-center gap-1.5 py-1 rounded border border-light-outline-variant font-label text-[11px] text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-50"
                  >
                    <Ms name={historyLoading ? "progress_activity" : "history"} className={`text-[13px] ${historyLoading ? "animate-spin" : ""}`} />
                    {historyLoading ? "Loading…" : "Load older commits"}
                  </button>
                )}
              </>
            ) : (
              <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No commits yet.</p>
            )
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Incoming changes */}
        <div className="flex flex-col">
          {renderSectionHeader("incoming", "Incoming Changes", inOut?.incoming.length ?? state.behind, "info", { uppercase: true })}
          {openSections.incoming &&
            (inOut?.upstream ? renderCommitMiniList(inOut.incoming, "No incoming commits — up to date with the remote.") : <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No upstream configured for this branch.</p>)}
        </div>

        {/* Outgoing changes */}
        <div className="flex flex-col">
          {renderSectionHeader("outgoing", "Outgoing Changes", inOut?.outgoing.length ?? state.ahead, "info", { uppercase: true })}
          {openSections.outgoing &&
            (inOut?.upstream ? renderCommitMiniList(inOut.outgoing, "No outgoing commits — everything is pushed.") : <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No upstream configured for this branch.</p>)}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Stashes */}
        <div className="flex flex-col">
          {renderSectionHeader("stashes", "Stashes", stashes.length, "muted", {
            uppercase: true,
            actions: iconAction("add", "Stash Changes", () => {
              setStashForm((p) => ({ open: !p.open, message: p.message }));
              setOpenSections((p) => ({ ...p, stashes: true }));
            }, { disabled: !state.dirty || busy !== null }),
          })}
          {openSections.stashes && (
            <>
              {stashForm.open && (
                <div className="px-3 pb-2 flex items-center gap-1">
                  <input
                    type="text"
                    value={stashForm.message}
                    autoFocus
                    onChange={(e) => setStashForm({ open: true, message: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitStash();
                      if (e.key === "Escape") setStashForm({ open: false, message: "" });
                    }}
                    placeholder="Stash message (optional)"
                    aria-label="Stash message"
                    className="flex-1 min-w-0 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-body text-[12px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-brand"
                  />
                  <button type="button" disabled={busy !== null} onClick={submitStash} className="px-2 py-1 rounded bg-brand text-white font-label text-[11px] disabled:opacity-40">
                    Stash
                  </button>
                </div>
              )}
              {stashes.length === 0 ? (
                <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No stashes.</p>
              ) : (
                <div className="flex flex-col pb-1">
                  {stashes.map((s) => (
                    <div key={s.ref} className="group flex items-start gap-1.5 pl-3 pr-2 py-1.5 hover:bg-light-surface-container-low">
                      <Ms name="archive" className="text-[13px] text-light-on-surface-variant shrink-0 mt-[2px]" />
                      <span className="flex-1 min-w-0 flex flex-col">
                        <span className="font-body text-[12.5px] leading-[16px] text-light-on-surface truncate" title={s.message}>
                          {s.message.replace(/^WIP on [^:]+:\s*/, "")}
                        </span>
                        <span className="font-mono text-[10px] text-light-on-surface-variant">
                          {s.ref}
                          {s.date ? ` · ${gitRelativeTime(s.date)}` : ""}
                        </span>
                      </span>
                      <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                        {iconAction("download", "Apply stash", () => applyStash(s, false), { disabled: busy !== null })}
                        {iconAction("open_in_new", "Pop stash", () => applyStash(s, true), { disabled: busy !== null })}
                        {iconAction("delete", "Drop stash", () => dropStash(s), { disabled: busy !== null, danger: true })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Branches */}
        <div className="flex flex-col">
          {renderSectionHeader("branches", "Branches", localBranches.length + remoteBranches.length, "muted", {
            uppercase: true,
            actions: iconAction("add", "Create branch", () => setBranchDialog({ mode: "create", value: "" })),
          })}
          {openSections.branches && (
            <div className="flex flex-col pb-1">
              {branches?.detached && <p className="px-3 pb-1 font-body text-[11px] text-warning">Detached HEAD — switch to a branch to commit or push.</p>}
              {localBranches.map((b) => (
                <div key={b.name} className="group flex items-center gap-1 pl-3 pr-2 py-1 hover:bg-light-surface-container-low">
                  <button
                    type="button"
                    disabled={b.current || busy !== null}
                    onClick={() => switchToBranch(b.name)}
                    title={b.subject || b.name}
                    className="flex-1 min-w-0 flex items-center gap-1.5 text-left disabled:cursor-default"
                  >
                    <Ms name={b.current ? "check" : "fork_right"} className={`text-[13px] shrink-0 ${b.current ? "text-brand" : "text-light-on-surface-variant"}`} />
                    <span className="font-body text-[12.5px] text-light-on-surface truncate flex-1">{b.name}</span>
                    {(b.ahead > 0 || b.behind > 0) && (
                      <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">
                        {b.ahead > 0 ? `↑${b.ahead}` : ""}
                        {b.behind > 0 ? ` ↓${b.behind}` : ""}
                      </span>
                    )}
                  </button>
                  <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                    {b.current && !state.detached && iconAction("edit", "Rename branch", () => setBranchDialog({ mode: "rename", from: b.name, value: b.name }))}
                    {!b.current && iconAction("delete", "Delete branch", () => deleteBranchFlow(b.name), { danger: true, disabled: busy !== null })}
                  </span>
                </div>
              ))}
              {remoteBranches.length > 0 && (
                <div className="flex flex-col mt-1">
                  <span className="px-3 py-0.5 font-label text-[10px] uppercase tracking-wide text-light-on-surface-variant">Remote</span>
                  {remoteBranches.slice(0, 20).map((b) => (
                    <button
                      key={b.name}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => switchToBranch(b.name)}
                      title={b.subject || b.name}
                      className="flex items-center gap-1.5 pl-5 pr-2 py-1 text-left hover:bg-light-surface-container-low disabled:opacity-50"
                    >
                      <Ms name="cloud" className="text-[13px] text-light-on-surface-variant shrink-0" />
                      <span className="font-body text-[12.5px] text-light-on-surface truncate flex-1">{b.name}</span>
                      <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">{b.sha}</span>
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => setBranchDialog({ mode: "create", value: "" })} className="mx-3 mt-1 inline-flex items-center justify-center gap-1 py-1 rounded border border-light-outline-variant font-label text-[11px] text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low">
                <Ms name="add" className="text-[13px]" /> Create new branch
              </button>
            </div>
          )}
        </div>

        <div className="mx-3 h-px bg-light-outline-variant my-1" />

        {/* Tags */}
        <div className="flex flex-col">
          {renderSectionHeader("tags", "Tags", tags.length, "muted", { uppercase: true })}
          {openSections.tags &&
            (tags.length === 0 ? (
              <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No tags.</p>
            ) : (
              <div className="flex flex-col pb-1">
                {tags.map((t) => (
                  <div key={t.name} className="flex items-center gap-1.5 pl-3 pr-2 py-1 hover:bg-light-surface-container-low" title={`${t.name}${t.subject ? ` — ${t.subject}` : ""}`}>
                    <Ms name="label" className="text-[13px] text-light-on-surface-variant shrink-0" />
                    <span className="font-body text-[12.5px] text-light-on-surface truncate flex-1">{t.name}</span>
                    <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">{t.sha}</span>
                  </div>
                ))}
              </div>
            ))}
        </div>

        {/* Remotes */}
        <div className="flex flex-col">
          {renderSectionHeader("remotes", "Remotes", remotes.length, "muted", { uppercase: true })}
          {openSections.remotes &&
            (remotes.length === 0 ? (
              <p className="px-3 pb-2 font-body text-[12px] text-light-on-surface-variant">No remotes configured.</p>
            ) : (
              <div className="flex flex-col pb-2">
                {remotes.map((r) => (
                  <div key={r.name} className="group flex items-center gap-1.5 pl-3 pr-2 py-1 hover:bg-light-surface-container-low" title={r.url}>
                    <Ms name="cloud" className="text-[13px] text-light-on-surface-variant shrink-0" />
                    <div className="flex-1 min-w-0 flex flex-col">
                      <span className="font-label text-[12px] text-light-on-surface truncate">{r.name}</span>
                      <span className="font-mono text-[10px] text-light-on-surface-variant truncate">{r.url}</span>
                    </div>
                    {iconAction("content_copy", "Copy remote URL", () => {
                      bridge().clipboard.write(r.url);
                      pushToast("Copied remote URL", "info");
                    })}
                  </div>
                ))}
              </div>
            ))}
        </div>
      </div>

      {/* Status bar footer */}
      <div className="shrink-0 h-7 px-2.5 border-t border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setBranchMenuOpen((v) => !v);
            setCommitMenuOpen(false);
            setMoreMenuOpen(false);
            setRepoMenuOpen(false);
          }}
          title={state.detached ? "Detached HEAD" : `Current branch: ${branchName}`}
          className="inline-flex items-center gap-1 min-w-0 font-body text-[11.5px] text-light-on-surface-variant hover:text-light-on-surface"
        >
          <Ms name="fork_right" className="text-[13px] shrink-0" />
          <span className="truncate max-w-[130px]">{branchName || "no branch"}</span>
        </button>
        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
          <span title="Commits ahead of upstream">↑{state.ahead}</span>
          <span title="Commits behind upstream">↓{state.behind}</span>
          {state.operation && <span className="font-label text-[10px] px-1 rounded bg-warning-container text-on-warning-container">{state.operation}</span>}
          <button
            type="button"
            title="Synchronize changes"
            aria-label="Synchronize changes"
            disabled={busy !== null}
            onClick={syncRemote}
            className="inline-flex items-center justify-center w-5 h-5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container disabled:opacity-40"
          >
            <Ms name="sync_alt" className={`text-[13px] ${busy === "sync" ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Branch create / rename inline dialog */}
      {branchDialog && (
        <div className="absolute inset-0 z-[70] bg-black/25 flex items-start justify-center pt-24 px-3" onClick={() => setBranchDialog(null)}>
          <form
            className="w-full max-w-[260px] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-3 flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              submitBranchDialog();
            }}
          >
            <div className="flex items-center gap-1.5 font-label text-[13px] text-light-on-surface">
              <Ms name="fork_right" className="text-[15px] text-brand" />
              {branchDialog.mode === "create" ? "Create branch" : `Rename branch "${branchDialog.from}"`}
            </div>
            <input
              ref={branchInputRef}
              type="text"
              value={branchDialog.value}
              onChange={(e) => setBranchDialog({ ...branchDialog, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Escape") setBranchDialog(null);
              }}
              placeholder="feature/branch-name"
              aria-label="Branch name"
              spellCheck={false}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-mono text-[12.5px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-brand"
            />
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button type="button" onClick={() => setBranchDialog(null)} className="px-2.5 py-1 rounded border border-light-outline-variant font-label text-[12px] text-light-on-surface hover:bg-light-surface-container-low">
                Cancel
              </button>
              <button type="submit" disabled={busy !== null || !branchDialog.value.trim()} className="px-2.5 py-1 rounded bg-brand text-white font-label text-[12px] disabled:opacity-40">
                {branchDialog.mode === "create" ? "Create & Switch" : "Rename"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VS Code-style file context menu */}
      {ctxMenu && (
        <div
          className="fixed z-[120] w-48 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1"
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 220) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { openDiff(ctxMenu.file, ctxMenu.staged); setCtxMenu(null); }}>
            <Ms name="difference" className="text-[14px] text-light-on-surface-variant" /> Open Changes
          </button>
          <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { openCodeFile(ctxMenu.file.path); setCtxMenu(null); }}>
            <Ms name="code" className="text-[14px] text-light-on-surface-variant" /> Open File
          </button>
          <div className="h-px bg-light-outline-variant my-1" />
          {ctxMenu.staged ? (
            <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { unstageFiles([ctxMenu.file.path]); setCtxMenu(null); }}>
              <Ms name="remove" className="text-[14px] text-light-on-surface-variant" /> Unstage Changes
            </button>
          ) : (
            <>
              <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { stageFiles([ctxMenu.file.path]); setCtxMenu(null); }}>
                <Ms name="add" className="text-[14px] text-light-on-surface-variant" /> Stage Changes
              </button>
              <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-error hover:bg-light-error-container/50" onClick={() => { const f = ctxMenu.file; setCtxMenu(null); discardFiles([{ path: f.path, untracked: f.status === "U" || f.status === "?" }]); }}>
                <Ms name="undo" className="text-[14px]" /> Discard Changes
              </button>
            </>
          )}
          <div className="h-px bg-light-outline-variant my-1" />
          <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { bridge().clipboard.write(ctxMenu.file.path); pushToast("Copied relative path", "info"); setCtxMenu(null); }}>
            <Ms name="content_copy" className="text-[14px] text-light-on-surface-variant" /> Copy Relative Path
          </button>
          <button type="button" className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low" onClick={() => { bridge().clipboard.write(splitRepoPath(ctxMenu.file.path).name); pushToast("Copied file name", "info"); setCtxMenu(null); }}>
            <Ms name="content_copy" className="text-[14px] text-light-on-surface-variant" /> Copy File Name
          </button>
        </div>
      )}
    </div>
  );
}
