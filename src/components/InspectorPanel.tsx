"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { SourceControlPanel } from "./SourceControlPanel";
import { bridge, hasBridge } from "@/lib/bridge";
import { formatTokens, shortPath } from "@/lib/format";
import type { GitState } from "@/shared/types";

function Card({ icon, title, right, children }: { icon: string; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="shrink-0 rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-gutter-xs">
        <div className="flex items-center gap-gutter-xs text-light-on-surface-variant min-w-0">
          <Ms name={icon} className="text-[15px] shrink-0" />
          <span className="font-label text-label-sm uppercase tracking-wide whitespace-nowrap">{title}</span>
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
  const rightTab = useApp((s) => s.rightTab);
  const setRightTab = useApp((s) => s.setRightTab);
  const setView = useApp((s) => s.setView);
  const setActiveTerminal = useApp((s) => s.setActiveTerminal);
  const pushToast = useApp((s) => s.pushToast);

  const directory = project?.directory || "";
  const dirRef = useRef(directory);
  dirRef.current = directory;

  /* --------------------------- Repository state --------------------------- */
  const [git, setGit] = useState<GitState | null>(null);
  const [gitError, setGitError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refreshGit = useCallback(async () => {
    const dir = dirRef.current;
    if (!dir || !hasBridge()) {
      setGit(null);
      setGitError(null);
      return;
    }
    try {
      const next: GitState = await bridge().git.state(dir);
      if (dirRef.current !== dir) return;
      setGit(next);
      setGitError(next && !next.isRepo && next.error ? next.error : null);
    } catch (err: any) {
      if (dirRef.current !== dir) return;
      setGitError(String(err?.message ?? err ?? "Could not read repository"));
    }
  }, []);

  const manualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshGit();
    } finally {
      setRefreshing(false);
    }
  }, [refreshGit]);

  // Reset + initial read whenever the active project directory changes.
  useEffect(() => {
    setGit(null);
    setGitError(null);
    if (!directory) return;
    refreshGit();
  }, [directory, refreshGit]);

  // Repository state stays in sync via the app-level watcher events + window focus.
  useEffect(() => {
    if (!directory || !hasBridge()) return;
    const b = bridge();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = b.git.onChanged((payload) => {
      if (payload.directory !== directory) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => refreshGit(), 120);
    });
    const onFocus = () => refreshGit();
    window.addEventListener("focus", onFocus);
    return () => {
      if (timer) clearTimeout(timer);
      off();
      window.removeEventListener("focus", onFocus);
    };
  }, [directory, refreshGit]);

  // If a source-control action happened elsewhere, refresh metadata when panel becomes visible.
  useEffect(() => {
    if (rightTab === "source" && directory) refreshGit();
  }, [rightTab, directory, refreshGit]);

  /* ------------------------------ Context tab ----------------------------- */
  const latestTokens = useMemo(() => [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens, [messages]);
  const contextTotal = contextUsage ? contextUsage.input + contextUsage.output : latestTokens ? (latestTokens.input ?? 0) + (latestTokens.output ?? 0) : 0;
  const contextPct = contextTotal > 0 ? Math.min(100, Math.round((contextTotal / 200_000) * 100)) : 0;
  const providerLogs = runLogs.filter((l) => l.providerId === (provider?.id ?? "opencode")).slice(-40);
  const runningShells = terminalTabs.filter((t) => t.kind === "shell" && !t.exited).length;
  const runningHere = running.filter((r) => r.providerId === provider?.id);
  const isShell = view === "shell";

  const changesCount = git?.isRepo ? git.staged.length + git.unstaged.length + git.conflicts.length : 0;
  const projectIsRepo = git ? git.isRepo : project?.vcs?.isRepo === true;
  const workspaceBranch = projectIsRepo ? (git?.isRepo ? git.branch : project?.vcs?.branch) || "—" : "—";
  const workspaceChanges = git?.isRepo ? changesCount : project?.vcs?.changes?.length ?? 0;
  const workspaceDirty = git?.isRepo ? git.dirty || git.conflicts.length > 0 : workspaceChanges > 0;

  const tabCls = (active: boolean) =>
    `relative inline-flex items-center justify-center gap-1.5 px-2 h-full rounded-t font-label text-[12px] transition-colors ${
      active ? "text-light-on-surface bg-light-surface-container-low" : "text-light-on-surface-variant hover:text-light-on-surface"
    }`;

  return (
    <aside className="w-[304px] shrink-0 border-l border-light-outline-variant bg-light-surface-container-low flex flex-col min-h-0">
      {/* Inspector tab bar */}
      <div role="tablist" aria-label="Inspector sections" className="shrink-0 h-9 px-1.5 flex items-stretch gap-0.5 border-b border-light-outline-variant bg-light-surface-container-lowest">
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === "context"}
          aria-label="Context"
          title="Project context, usage and logs"
          onClick={() => setRightTab("context")}
          className={tabCls(rightTab === "context")}
        >
          <Ms name="layers" className="text-[14px]" />
          <span>Context</span>
          {rightTab === "context" && <span className="absolute left-2 right-2 bottom-0 h-[2px] rounded-t bg-brand" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          id="inspector-tab-source-control"
          aria-selected={rightTab === "source"}
          aria-label="Source Control"
          title="Git source control"
          onClick={() => setRightTab("source")}
          className={tabCls(rightTab === "source")}
        >
          <Ms name="fork_right" className="text-[14px]" />
          <span>Source Control</span>
          {changesCount > 0 && (
            <span className="font-mono text-[10px] leading-4 px-1.5 rounded-full bg-warning-container text-on-warning-container tabular-nums">{changesCount}</span>
          )}
          {rightTab === "source" && <span className="absolute left-2 right-2 bottom-0 h-[2px] rounded-t bg-brand" aria-hidden="true" />}
        </button>
      </div>

      {/* CONTEXT PANEL — stays mounted so local state survives tab switches */}
      <div className={rightTab === "context" ? "flex-1 flex flex-col gap-gutter-md overflow-y-auto min-h-0 p-gutter-md" : "hidden"}>
        {/* Card 1: Project & Workspace */}
        <Card
          icon="folder_open"
          title="Project & Workspace"
          right={
            directory ? (
              <button
                type="button"
                title="Open workspace folder"
                aria-label="Open workspace folder"
                className="text-light-on-surface-variant hover:text-light-on-surface transition-colors"
                onClick={() => hasBridge() && bridge().shell.openPath(directory)}
              >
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
                {projectIsRepo ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body text-body-sm text-light-on-surface-variant">Git branch</span>
                      <button
                        type="button"
                        onClick={() => setRightTab("source")}
                        title="Open Source Control"
                        className="font-mono text-mono-sm text-light-on-surface hover:text-brand truncate max-w-[160px]"
                      >
                        {workspaceBranch}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body text-body-sm text-light-on-surface-variant">Working tree</span>
                      {workspaceDirty ? (
                        <button type="button" onClick={() => setRightTab("source")} className="font-label text-label-sm text-warning tabular-nums hover:underline">
                          {workspaceChanges} changed
                        </button>
                      ) : (
                        <span className="font-label text-label-sm text-success">clean</span>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body text-body-sm text-light-on-surface-variant">Type</span>
                      <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface">
                        <Ms name="folder" className="text-[13px] text-light-on-surface-variant" />
                        Local folder
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body text-body-sm text-light-on-surface-variant">Version control</span>
                      <span className="font-label text-label-sm text-light-on-surface-variant">Not initialized</span>
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRightTab("source")}
                className="mt-0.5 inline-flex items-center justify-center gap-1.5 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low transition-colors"
              >
                <Ms name={projectIsRepo ? "fork_right" : "folder_git"} className={`text-[14px] ${projectIsRepo ? "text-brand" : "text-light-on-surface-variant"}`} />
                {projectIsRepo ? "Open Source Control" : "Source Control & Git setup"}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setView("projects")} className="text-left font-body text-body-sm text-light-primary hover:underline">
              Choose a project to inspect files &amp; source control…
            </button>
          )}
        </Card>

        {isShell ? (
          <>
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
      </div>

      {/* SOURCE CONTROL PANEL — dedicated tab, kept mounted so drafts/state survive provider switches */}
      <div className={rightTab === "source" ? "flex-1 flex flex-col min-h-0 overflow-hidden" : "hidden"}>
        <SourceControlPanel
          directory={directory}
          project={project}
          projects={projects}
          git={git}
          gitError={gitError}
          refreshing={refreshing}
          refreshGit={manualRefresh}
        />
      </div>
    </aside>
  );
}
