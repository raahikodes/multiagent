"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { formatTokens, relativeTime, shortPath, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Project } from "@/shared/types";

function useTick(ms = 1000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function duration(startedAt: number): string {
  const s = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

function PanelSection({ icon, title, right, children }: { icon: string; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-light-outline-variant bg-white/85 backdrop-blur p-gutter-md flex flex-col gap-2 shadow-[0_1px_3px_rgba(30,22,85,0.04),0_8px_24px_rgba(76,58,160,0.05)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-label text-[11px] uppercase tracking-[0.06em] text-light-on-surface-variant">
          <Ms name={icon} className="text-[15px] text-light-outline" />
          {title}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function KV({ k, v, mono = false, title }: { k: string; v: React.ReactNode; mono?: boolean; title?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">{k}</span>
      <span className={`text-right truncate ${mono ? "font-mono text-mono-sm" : "font-label text-label-sm"} text-light-on-surface`} title={title}>
        {v}
      </span>
    </div>
  );
}

export function ContextPanel() {
  const provider = useActiveProvider();
  const activeProvider = useApp((s) => s.activeProvider);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const meta = useApp((s) => s.activeConversationMeta);
  const messages = useApp((s) => s.messages);
  const running = useApp((s) => s.running);
  const contextUsage = useApp((s) => s.contextUsage);
  const runLogs = useApp((s) => s.runLogs);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const toggleArchive = useApp((s) => s.toggleArchive);
  const composerModel = useApp((s) => s.composerModel);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const projectsList = useApp((s) => s.projects);
  const [git, setGit] = useState<{ vcs: Project["vcs"]; changes: { path: string; status: string }[] } | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  useTick(1000);

  const project = projects.find((p) => p.id === activeProjectId);
  const directory = project?.directory || meta?.projectPath || null;

  useEffect(() => {
    if (!directory || !hasBridge()) {
      setGit(null);
      return;
    }
    let alive = true;
    const load = () =>
      bridge()
        .projects.git(directory)
        .then((g) => alive && setGit(g))
        .catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [directory]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [runLogs.length]);

  const referencedFiles = useMemo(() => {
    const set = new Set<string>();
    const re = /(?:^|[\s`'"(])((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.-]+)+\.[A-Za-z0-9]{1,8})/g;
    for (const m of messages.slice(-10)) {
      if (m.role === "user") {
        let match: RegExpExecArray | null;
        while ((match = re.exec(m.content))) {
          if (!match[1].includes("://")) set.add(match[1]);
          if (set.size >= 12) break;
        }
      }
    }
    return [...set].slice(0, 10);
  }, [messages]);

  const providerLogs = runLogs.filter((l) => l.providerId === activeProvider).slice(-40);
  const runningHere = running.filter((r) => r.providerId === activeProvider);
  const latestTokens = useMemo(() => [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens, [messages]);
  const totalTokens = messages.reduce((n, m) => n + (m.tokens?.input ?? 0) + (m.tokens?.output ?? 0), 0);
  const contextTotal = contextUsage ? contextUsage.input + contextUsage.output : latestTokens ? (latestTokens.input ?? 0) + (latestTokens.output ?? 0) : 0;
  const contextPct = contextTotal > 0 ? Math.min(100, Math.round((contextTotal / 200_000) * 100)) : 0;
  const rawChanges = git?.changes?.length ? git.changes : (project?.vcs?.changes ?? []).map((line) => ({ status: line.slice(0, 2).trim() || "M", path: line.slice(3).trim() }));

  return (
    <aside className="w-[300px] shrink-0 border-l border-light-outline-variant bg-white/55 backdrop-blur-xl overflow-y-auto p-gutter-md flex flex-col gap-gutter-md">
      <PanelSection
        icon="folder_open"
        title="Project & workspace"
        right={
          project ? (
            <button type="button" title="Reveal in Finder" onClick={() => hasBridge() && bridge().shell.openPath(project.directory)} className="text-light-on-surface-variant hover:text-light-on-surface">
              <Ms name="open_in_new" className="text-[15px]" />
            </button>
          ) : undefined
        }
      >
        {project ? (
          <>
            <div className="font-title text-title-md text-light-on-surface truncate">{project.name}</div>
            <div className="font-mono text-mono-sm text-light-on-surface-variant break-all" title={project.directory}>
              {shortPath(project.directory)}
            </div>
            <KV k="Git branch" v={git?.vcs?.branch ?? project.vcs?.branch ?? "—"} mono />
            <KV
              k="Working tree"
              v={
                git?.vcs?.dirty ?? project.vcs?.dirty ? (
                  <span className="text-warning">{rawChanges.length} changed</span>
                ) : (
                  <span className="text-success">clean</span>
                )
              }
            />
          </>
        ) : (
          <p className="font-body text-body-sm text-light-on-surface-variant">No project selected. Pick or create one in Projects to share a working directory across agents.</p>
        )}
      </PanelSection>

      <PanelSection
        icon="difference"
        title="Modified files"
        right={<span className="px-1.5 py-0.5 rounded bg-light-surface-container font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{rawChanges.length}</span>}
      >
        {rawChanges.length > 0 ? (
          <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
            {rawChanges.slice(0, 30).map((c) => (
              <div className="flex items-center gap-2 min-w-0" key={`${c.status}-${c.path}`} title={c.path}>
                <span
                  className={`font-mono text-[11px] w-4 text-center font-semibold shrink-0 ${
                    c.status.startsWith("A") || c.status === "??" ? "text-success" : c.status.startsWith("D") ? "text-light-error" : "text-warning"
                  }`}
                >
                  {c.status}
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface truncate">{c.path}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="font-body text-body-sm text-light-on-surface-variant">{directory ? "No uncommitted changes detected." : "No working directory."}</p>
        )}
      </PanelSection>

      {referencedFiles.length > 0 && (
        <PanelSection icon="description" title="Referenced files">
          {referencedFiles.map((f) => (
            <div className="flex items-center gap-1.5 min-w-0" key={f} title={f}>
              <Ms name="draft" className="text-[14px] text-light-outline shrink-0" />
              <span className="font-mono text-mono-sm text-light-on-surface truncate">{f}</span>
            </div>
          ))}
        </PanelSection>
      )}

      <PanelSection icon="bolt" title="Context usage">
        <div className="flex items-center justify-between">
          <span className="font-body text-body-sm text-light-on-surface-variant">Session tokens</span>
          <span className="font-mono text-mono-sm text-light-on-surface tabular-nums">{formatTokens(contextTotal || totalTokens)}</span>
        </div>
        <div className="h-1.5 rounded-full bg-light-surface-container overflow-hidden">
          <div className="h-full rounded-full bg-light-primary transition-all" style={{ width: `${Math.max(contextTotal ? 4 : 0, contextPct)}%` }} />
        </div>
        <div className="flex items-center justify-between font-body text-[11.5px] text-light-on-surface-variant">
          <span>{contextPct > 0 ? `${contextPct}% of ~200k window` : "No usage reported yet"}</span>
          {contextUsage && (
            <span>
              {formatTokens(contextUsage.input)} in · {formatTokens(contextUsage.output)} out
            </span>
          )}
        </div>
        <div className="h-px bg-light-outline-variant my-1" />
        <KV k="Model" v={composerModel || meta?.model || "provider default"} mono />
        <KV k="Provider" v={provider?.name ?? activeProvider} />
        {meta?.nativeId && <KV k="Session ID" v={<span title={meta.nativeId}>{truncate(meta.nativeId, 16)}</span>} mono />}
      </PanelSection>

      <PanelSection
        icon="schedule"
        title="Agent activity"
        right={
          running.length > 0 ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-light-primary-container text-white font-label text-[10px]">{running.length} active</span>
          ) : undefined
        }
      >
        {runningHere.length > 0 ? (
          runningHere.map((r) => (
            <div className="flex items-center gap-2" key={r.runId}>
              <Ms name="progress_activity" className="text-[16px] text-light-primary animate-spin shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-label text-label-sm text-light-on-surface truncate">{truncate(r.label || "Running task", 34)}</div>
                <div className="font-body text-[11px] text-light-on-surface-variant">running · {duration(r.startedAt)}</div>
              </div>
            </div>
          ))
        ) : (
          <p className="font-body text-body-sm text-light-on-surface-variant">{provider?.installed ? `${provider.name} is idle.` : `${provider?.name ?? "This provider"} is not available.`}</p>
        )}
        {running
          .filter((r) => r.providerId !== activeProvider)
          .map((r) => (
            <div className="flex items-center gap-2" key={r.runId}>
              <Ms name="progress_activity" className="text-[14px] text-light-secondary animate-spin shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-label text-label-sm text-light-on-surface truncate">{truncate(r.label || "Running", 34)}</div>
                <div className="font-body text-[11px] text-light-on-surface-variant">
                  {r.providerId} · {duration(r.startedAt)}
                </div>
              </div>
            </div>
          ))}
        {meta && (
          <div className="flex items-center gap-1.5 mt-1">
            <button
              type="button"
              onClick={() => toggleFavorite(meta)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface"
            >
              <Ms name="keep" filled={meta.favorite} className={`text-[14px] ${meta.favorite ? "text-warning" : "text-light-outline"}`} />
              {meta.favorite ? "Pinned" : "Pin"}
            </button>
            <button
              type="button"
              onClick={() => toggleArchive(meta)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface"
            >
              <Ms name={meta.archived ? "unarchive" : "archive"} className="text-[14px] text-light-outline" />
              {meta.archived ? "Unarchive" : "Archive"}
            </button>
          </div>
        )}
      </PanelSection>

      <PanelSection
        icon="terminal"
        title="Execution logs"
        right={
          <button
            type="button"
            title={`Open ${provider?.name ?? "provider"} native interactive CLI in terminal`}
            onClick={() => launchTerminal({ kind: "agent", providerId: activeProvider, cwd: directory || undefined })}
            className="text-light-on-surface-variant hover:text-light-on-surface"
          >
            <Ms name="open_in_new" className="text-[15px]" />
          </button>
        }
      >
        <div ref={logRef} className="bg-light-surface-container-low border border-light-outline-variant rounded p-2 max-h-40 min-h-[52px] overflow-y-auto font-mono text-[11px] leading-relaxed text-light-on-surface-variant">
          {providerLogs.length ? (
            providerLogs.map((l, i) => (
              <div key={i} className="break-words">
                <span className="text-light-outline">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span> {l.line}
              </div>
            ))
          ) : (
            <span>No execution logs yet. Run a prompt to stream process output here.</span>
          )}
        </div>
        {provider?.limitations?.length ? <p className="font-body text-[11.5px] leading-snug text-light-on-surface-variant">{provider.limitations[0]}</p> : null}
      </PanelSection>
    </aside>
  );
}
