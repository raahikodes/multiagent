"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo, StatusBadge } from "./ProviderLogo";
import { relativeTime } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderId, ProviderStatus } from "@/shared/types";

const CAPABILITY_LABELS: Record<string, string> = {
  streaming: "Streaming",
  resume: "Resume",
  modelSelection: "Models",
  reasoningEffort: "Effort",
  approvals: "Approvals",
  sandbox: "Sandbox",
  attachments: "Files",
  history: "History",
  interactiveTerminal: "Terminal",
  compare: "Compare",
};

export function ProvidersView() {
  const providers = useApp((s) => s.providers);
  const loading = useApp((s) => s.providersLoading);
  const refreshProviders = useApp((s) => s.refreshProviders);
  const detectProvider = useApp((s) => s.detectProvider);
  const removeCustomProvider = useApp((s) => s.removeCustomProvider);
  const setAddCliOpen = useApp((s) => s.setAddCliOpen);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const pushToast = useApp((s) => s.pushToast);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const projects = useApp((s) => s.projects);

  const [editingExec, setEditingExec] = useState<ProviderId | null>(null);
  const [execValue, setExecValue] = useState("");
  const [detecting, setDetecting] = useState<ProviderId | null>(null);
  const [logsOpen, setLogsOpen] = useState<ProviderId | null>(null);
  const [logs, setLogs] = useState<{ integration: string[]; logs: { at: number; line: string }[] } | null>(null);

  useEffect(() => {
    if (!logsOpen || !hasBridge()) {
      setLogs(null);
      return;
    }
    bridge()
      .providers.logs(logsOpen)
      .then(setLogs)
      .catch(() => setLogs(null));
  }, [logsOpen, providers]);

  const runDetect = async (id: ProviderId, executable?: string) => {
    setDetecting(id);
    const status = await detectProvider(id, executable);
    setDetecting(null);
    if (status) {
      pushToast(status.installed ? `${status.name} ${status.version ? `v${status.version}` : ""} detected and verified` : `${status.name} was not found on this machine`, status.installed ? "success" : "error");
      setEditingExec(null);
    }
  };

  const openConfig = async (p: ProviderStatus) => {
    if (!hasBridge()) return;
    const ok = await bridge().providers.openConfig(p.id);
    if (!ok) pushToast(`No configuration directory found at ${p.configPath ?? "the expected location"}`, "info");
  };

  const launchInteractive = (p: ProviderStatus) => {
    const project = projects.find((x) => x.id === activeProjectId);
    launchTerminal({ kind: "agent", providerId: p.id, title: `${p.name} CLI`, command: p.resolvedPath ?? undefined, cwd: project?.directory });
  };

  const authLabel = (p: ProviderStatus) =>
    p.authStatus === "authenticated" ? "Authenticated" : p.authStatus === "not-authenticated" ? "Not authenticated" : p.authStatus === "not-required" ? "Not required" : "Unknown (native CLI)";

  const installedCount = providers.filter((p) => p.installed).length;
  return (
    <div className="flex-1 overflow-y-auto px-gutter-xl py-gutter-lg flex flex-col min-w-0">
      <div className="px-gutter-xl py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-md shrink-0 -mx-gutter-xl -mt-gutter-lg mb-gutter-lg">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <h1 className="font-title text-title-md text-light-on-surface whitespace-nowrap">Agent Providers</h1>
          <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant shrink-0">
            <span className="font-mono text-mono-sm tabular-nums">{installedCount} of {providers.length} active</span>
          </span>
        </div>
        <div className="flex items-center gap-gutter-xs shrink-0">
          <button
            type="button"
            onClick={() => refreshProviders()}
            disabled={loading}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 font-label text-label-sm transition-colors"
          >
            <Ms name={loading ? "progress_activity" : "sync"} className={`text-[15px] ${loading ? "animate-spin" : ""}`} />
            Detect all
          </button>
          <button
            type="button"
            onClick={() => setAddCliOpen(true)}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors font-label text-label-sm"
          >
            <Ms name="add" className="text-[15px]" />
            Add CLI
          </button>
        </div>
      </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-gutter-md">
          {providers.map((p) => {
            const isEditing = editingExec === p.id;
            return (
              <div key={p.id} className={`rounded-lg border p-gutter-lg flex flex-col gap-2 ${p.installed ? "border-light-outline-variant bg-light-surface-container-lowest" : "border-light-outline-variant/70 bg-light-surface-container-low"}`}>
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-lg bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface shrink-0">
                    <ProviderLogo id={p.id} name={p.name} className="w-5 h-5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <div className="font-title text-title-md text-light-on-surface truncate">{p.name}</div>
                      {p.custom && <StatusBadge tone="neutral">custom</StatusBadge>}
                    </div>
                    <div className="font-body text-body-sm text-light-on-surface-variant truncate">{p.tagline}</div>
                  </div>
                  <StatusBadge tone={p.health === "healthy" ? "success" : p.health === "degraded" ? "warning" : p.health === "error" ? "error" : "neutral"}>
                    <span className={`w-1.5 h-1.5 rounded-full ${p.health === "healthy" ? "bg-success" : p.health === "degraded" ? "bg-warning" : p.health === "error" ? "bg-light-error" : "bg-light-outline"}`} />
                    {p.health === "healthy" ? "Ready" : p.health === "degraded" ? "Degraded" : p.health === "error" ? "Error" : "Not installed"}
                  </StatusBadge>
                </div>

                <div className="flex flex-col gap-1 mt-1">
                  {[
                    { icon: "download", label: "Installation", value: p.installed ? (p.version ? `v${p.version}` : "installed (version unknown)") : "not detected", tone: p.installed ? "" : "text-light-on-surface-variant" },
                    { icon: "key", label: "Authentication", value: authLabel(p), tone: p.authStatus === "authenticated" ? "text-success" : p.authStatus === "not-authenticated" ? "text-warning" : "" },
                    { icon: "terminal", label: "Executable", value: p.resolvedPath ?? p.executable ?? "—", title: p.resolvedPath ?? p.executable ?? "" },
                    { icon: "settings", label: "Config location", value: p.configPath ?? "—", title: p.configPath ?? "" },
                    { icon: "history", label: "History", value: p.capabilities.history ? (p.historyAvailable ? `${p.historyCount} conversations discovered` : "no local history yet") : p.custom && p.historyLocation ? "path stored (adapter required)" : "not supported by provider" },
                    { icon: "schedule", label: "Last checked", value: p.lastChecked ? relativeTime(Date.parse(p.lastChecked)) : "never" },
                  ].map((row) => (
                    <div className="flex items-center gap-2 min-w-0" key={row.label}>
                      <Ms name={row.icon} className="text-[15px] text-light-outline w-[74px] shrink-0" />
                      <span className="font-label text-label-sm text-light-on-surface-variant w-[88px] shrink-0">{row.label}</span>
                      <span className={`font-mono text-mono-sm truncate ${row.tone || "text-light-on-surface"}`} title={row.title ?? row.value}>
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1 mt-1">
                  {Object.entries(p.capabilities).map(([key, on]) => (
                    <span
                      key={key}
                      title={`${CAPABILITY_LABELS[key] ?? key}: ${on ? "supported" : "not supported"}`}
                      className={`px-1.5 py-0.5 rounded font-label text-[10.5px] border ${
                        on ? "border-light-secondary/20 bg-light-secondary-container/60 text-light-on-secondary-container" : "border-light-outline-variant bg-light-surface-container text-light-outline line-through opacity-70"
                      }`}
                    >
                      {CAPABILITY_LABELS[key] ?? key}
                    </span>
                  ))}
                </div>

                {p.limitations.map((l, i) => (
                  <div key={i} className="rounded border border-warning/20 bg-warning-container/60 px-2.5 py-1.5 font-body text-[12px] leading-snug text-on-warning-container">
                    {l}
                  </div>
                ))}
                {p.lastError && !p.installed && <div className="font-body text-body-sm text-light-on-surface-variant">{p.lastError}</div>}

                {isEditing && (
                  <div className="mt-2">
                    <label className="block font-label text-label-sm text-light-on-surface mb-1">Executable name or absolute path</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        value={execValue}
                        onChange={(e) => setExecValue(e.target.value)}
                        placeholder={p.custom ? "/usr/local/bin/my-agent" : p.executable || "/path/to/cli"}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") runDetect(p.id, execValue);
                          if (e.key === "Escape") setEditingExec(null);
                        }}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded border border-light-outline-variant bg-light-surface font-mono text-mono-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => runDetect(p.id, execValue)}
                        disabled={detecting === p.id}
                        className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 font-label text-label-sm"
                      >
                        {detecting === p.id ? <Ms name="progress_activity" className="text-[15px] animate-spin" /> : "Save"}
                      </button>
                    </div>
                    <p className="mt-1 font-body text-[11px] text-light-on-surface-variant">Leave empty to use auto-detection from your PATH.</p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-3 border-t border-light-outline-variant">
                  <button
                    type="button"
                    onClick={() => runDetect(p.id)}
                    disabled={detecting === p.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 font-label text-label-sm"
                  >
                    <Ms name={detecting === p.id ? "progress_activity" : "refresh"} className={`text-[15px] ${detecting === p.id ? "animate-spin" : ""}`} />
                    {p.installed ? "Verify" : "Detect"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingExec(isEditing ? null : p.id);
                      setExecValue(p.resolvedPath ?? (p.custom ? p.executable ?? "" : p.executable ?? ""));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface"
                  >
                    <Ms name="edit" className="text-[15px]" /> Configure path
                  </button>
                  <button
                    type="button"
                    onClick={() => openConfig(p)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                    title="Open config directory"
                  >
                    <Ms name="folder_open" className="text-[15px]" /> Config
                  </button>
                  <button
                    type="button"
                    onClick={() => launchInteractive(p)}
                    disabled={!p.installed}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-light-surface-container-low disabled:opacity-40 font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                    title="Start native interactive CLI in the terminal"
                  >
                    <Ms name="terminal" className="text-[15px]" /> Launch CLI
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogsOpen(logsOpen === p.id ? null : p.id)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                    title="View integration logs"
                  >
                    <Ms name="description" className="text-[15px]" /> Logs
                  </button>
                  {p.docsUrl && (
                    <button
                      type="button"
                      onClick={() => hasBridge() && bridge().providers.openDocs(p.id)}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                      title="Open provider docs"
                    >
                      <Ms name="open_in_new" className="text-[15px]" /> Docs
                    </button>
                  )}
                  {p.custom && (
                    <button
                      type="button"
                      onClick={() => removeCustomProvider(p.id)}
                      className="ml-auto inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-error-container text-light-on-surface-variant hover:text-light-error"
                      title="Remove custom provider"
                    >
                      <Ms name="delete" className="text-[15px]" />
                    </button>
                  )}
                </div>

                {logsOpen === p.id && (
                  <div className="mt-1">
                    <div className="font-label text-label-sm text-light-on-surface mb-1">Integration logs</div>
                    <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-2 max-h-44 overflow-y-auto font-mono text-[11px] leading-relaxed text-light-on-surface-variant whitespace-pre-wrap break-words">
                      {logs ? (
                        logs.logs.length === 0 ? (
                          <span className="text-light-outline">No run logs yet for this provider.</span>
                        ) : (
                          logs.logs.map((l, i) => (
                            <div key={i}>
                              <span className="text-light-outline">{new Date(l.at).toLocaleTimeString()}</span> {l.line}
                            </div>
                          ))
                        )
                      ) : (
                        "Loading…"
                      )}
                    </div>
                    <p className="mt-1 font-body text-[11px] text-light-on-surface-variant">API keys and passwords are never written to logs.</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-gutter-lg mt-5">
          <div className="flex items-center gap-1.5 font-label text-label-sm uppercase tracking-[0.06em] text-light-on-surface-variant mb-2">
            <Ms name="info" className="text-[15px] text-light-outline" /> Integration approach &amp; honest limitations
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
            Each provider is an independent adapter with its own verified CLI invocation (stdin/stdout streaming, JSON/NDJSON where the CLI supports it) and its own read-only history reader. Providers that do not expose a public
            history interface (Cursor) or resume mechanism (Aider) are marked accordingly — MultiAgent never fabricates history or writes to undocumented provider databases. Imported conversations keep their original provider session
            ID and raw metadata alongside a normalized message view.
          </p>
        </div>
    </div>
  );
}
