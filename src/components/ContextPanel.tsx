"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Icon } from "./Icon";
import { formatTokens, relativeTime, shortPath, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Project } from "@/shared/types";

export function useTick(ms = 1000) {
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
    const load = () => bridge().projects.git(directory).then((g) => alive && setGit(g)).catch(() => {});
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
  const totalTokens = messages.reduce((n, m) => n + (m.tokens?.input ?? 0) + (m.tokens?.output ?? 0), 0);
  const contextTotal = contextUsage ? contextUsage.input + contextUsage.output : 0;
  const contextPct = contextTotal > 0 ? Math.min(100, Math.round((contextTotal / 200_000) * 100)) : 0;
  const changes = git?.changes?.length ? git.changes : (project?.vcs?.changes ?? []).map((line) => ({ status: line.slice(0, 2).trim() || "M", path: line.slice(3).trim() }));

  return (
    <aside className="context-panel">
      <div className="panel-card">
        <div className="panel-card-title">
          <Icon name="folder" size={12} /> Project & workspace
        </div>
        {project ? (
          <>
            <div className="flex-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>{project.name}</strong>
              <button className="icon-btn" title="Reveal in Finder" onClick={() => hasBridge() && bridge().shell.openPath(project.directory)}>
                <Icon name="external" size={13} />
              </button>
            </div>
            <div className="mono muted" title={project.directory} style={{ wordBreak: "break-all", marginBottom: 7 }}>
              {shortPath(project.directory)}
            </div>
            <div className="kv-row">
              <span className="kv-key">Git branch</span>
              <span className="kv-val mono">{git?.vcs?.branch ?? project.vcs?.branch ?? "—"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Working tree</span>
              <span className="kv-val">
                {(git?.vcs?.dirty ?? project.vcs?.dirty) ? (
                  <span style={{ color: "#fcd34d" }}>{changes.length} changed</span>
                ) : (
                  <span style={{ color: "#6ee7b7" }}>clean</span>
                )}
              </span>
            </div>
          </>
        ) : (
          <div className="tiny muted" style={{ lineHeight: 1.5 }}>
            No project selected. Pick or create one in the Projects tab to run agents in a shared working directory.
          </div>
        )}
      </div>

      <div className="panel-card">
        <div className="panel-card-title">
          <Icon name="file" size={12} /> Modified files
          <span className="pill" style={{ marginLeft: "auto", fontSize: 9.5, padding: "0 6px" }}>{changes.length}</span>
        </div>
        {changes.length > 0 ? (
          <div style={{ maxHeight: 150, overflowY: "auto" }}>
            {changes.slice(0, 30).map((c) => (
              <div className="change-row" key={`${c.status}-${c.path}`} title={c.path}>
                <span className={`change-status ${c.status === "??" ? "untracked" : c.status[0]}`}>{c.status}</span>
                <span>{c.path}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="tiny muted">{directory ? "No uncommitted changes detected." : "No working directory."}</div>
        )}
      </div>

      {referencedFiles.length > 0 && (
        <div className="panel-card">
          <div className="panel-card-title">
            <Icon name="file" size={12} /> Referenced files
          </div>
          {referencedFiles.map((f) => (
            <div className="change-row" key={f} title={f}>
              <Icon name="file" size={11} />
              <span>{f}</span>
            </div>
          ))}
        </div>
      )}

      <div className="panel-card">
        <div className="panel-card-title">
          <Icon name="sparkle" size={12} /> Context usage
        </div>
        <div className="flex-between">
          <span className="tiny muted">Session tokens</span>
          <span className="mono" style={{ fontSize: 11.5 }}>{formatTokens(contextTotal || totalTokens)}</span>
        </div>
        <div className="usage-bar">
          <div className="usage-bar-fill" style={{ width: `${Math.max(contextTotal ? 4 : 0, contextPct)}%` }} />
        </div>
        <div className="flex-between tiny muted">
          <span>{contextPct > 0 ? `${contextPct}% of ~200k window` : "No usage reported yet"}</span>
          {contextUsage && <span>{formatTokens(contextUsage.input)} in · {formatTokens(contextUsage.output)} out</span>}
        </div>
        <div className="divider" />
        <div className="kv-row">
          <span className="kv-key">Model</span>
          <span className="kv-val">{composerModel || meta?.model || "provider default"}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Provider</span>
          <span className="kv-val">{provider?.name ?? activeProvider}{contextPct > 0 ? "" : " · native CLI"}</span>
        </div>
        {meta?.nativeId && (
          <div className="kv-row">
            <span className="kv-key">Session ID</span>
            <span className="kv-val mono" title={meta.nativeId} style={{ maxWidth: 150 }}>
              {truncate(meta.nativeId, 18)}
            </span>
          </div>
        )}
      </div>

      <div className="panel-card">
        <div className="panel-card-title">
          <Icon name="clock" size={12} /> Agent activity
          {running.length > 0 && <span className="pill cyan" style={{ marginLeft: "auto", fontSize: 9.5 }}>{running.length} active</span>}
        </div>
        {runningHere.length > 0 ? (
          runningHere.map((r) => (
            <div className="activity-row" key={r.runId}>
              <span className="running-pulse" style={{ width: 12, height: 12 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{truncate(r.label || "Running task", 34)}</div>
                <div className="tiny muted">running · {duration(r.startedAt)}</div>
              </div>
            </div>
          ))
        ) : (
          <div className="tiny muted" style={{ marginBottom: running.length ? 8 : 0 }}>
            {provider?.installed ? `${provider.name} is idle.` : `${provider?.name ?? "This provider"} is not available.`}
          </div>
        )}
        {running.filter((r) => r.providerId !== activeProvider).map((r) => (
          <div className="activity-row" key={r.runId}>
            <span className="running-pulse" style={{ width: 10, height: 10, borderWidth: 1.5 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11.5 }}>{truncate(r.label || "Running", 36)}</div>
              <div className="tiny muted">{r.providerId} · {duration(r.startedAt)}</div>
            </div>
          </div>
        ))}
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          {meta && (
            <>
              <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => toggleFavorite(meta)}>
                <Icon name="star" size={12} style={{ color: meta.favorite ? "#fbbf24" : undefined }} />
                {meta.favorite ? "Pinned" : "Pin"}
              </button>
              <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => toggleArchive(meta)}>
                <Icon name="archive" size={12} />
                {meta.archived ? "Unarchive" : "Archive"}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-card-title">
          <Icon name="terminal" size={12} /> Execution logs
          <button
            className="icon-btn"
            style={{ marginLeft: "auto", width: 22, height: 22 }}
            title={`Open ${provider?.name ?? "provider"} interactive CLI in terminal`}
            onClick={() => launchTerminal({ kind: "agent", providerId: activeProvider, cwd: directory || undefined })}
          >
            <Icon name="terminal" size={12} />
          </button>
        </div>
        <div className="logs-box" ref={logRef} style={{ maxHeight: 150, minHeight: 54 }}>
          {providerLogs.length ? (
            providerLogs.map((l, i) => (
              <div key={i}>
                <span style={{ color: "var(--text-3)" }}>{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span> {l.line}
              </div>
            ))
          ) : (
            <span className="muted">No execution logs yet. Run a prompt to stream process output here.</span>
          )}
        </div>
        {provider?.limitations?.length ? (
          <div className="tiny muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
            {provider.limitations[0]}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
