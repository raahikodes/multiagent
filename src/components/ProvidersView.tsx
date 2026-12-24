"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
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
      pushToast(
        status.installed
          ? `${status.name} ${status.version ? `v${status.version}` : ""} detected and verified`
          : `${status.name} was not found on this machine`,
        status.installed ? "success" : "error",
      );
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
    launchTerminal({
      kind: "agent",
      providerId: p.id,
      title: `${p.name} CLI`,
      command: p.resolvedPath ?? undefined,
      cwd: project?.directory,
    });
  };

  const authLabel = (p: ProviderStatus) =>
    p.authStatus === "authenticated" ? "Authenticated" : p.authStatus === "not-authenticated" ? "Not authenticated" : p.authStatus === "not-required" ? "Not required" : "Unknown (check native CLI)";

  return (
    <div className="view-scroll">
      <div className="view-inner">
        <div className="view-header">
          <div>
            <h1 className="view-title">Agent Providers</h1>
            <p className="view-subtitle">
              MultiAgent detects and drives the real CLI tools installed on your machine. Nothing is emulated and no credentials are copied — secrets never appear in logs.
            </p>
          </div>
          <button className="btn btn-primary" onClick={() => refreshProviders()} disabled={loading}>
            {loading ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
            Detect all providers
          </button>
        </div>

        <div className="card-grid">
          {providers.map((p) => {
            const isEditing = editingExec === p.id;
            return (
              <div key={p.id} className={`card ${p.installed ? "highlight" : ""}`} style={{ opacity: p.installed ? 1 : 0.92 }}>
                <div className="card-head">
                  <ProviderGlyph provider={p} size="lg" status={p.health} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="card-title">{p.name}</div>
                    <div className="card-sub">{p.tagline}</div>
                  </div>
                  <span className={`pill ${p.health === "healthy" ? "green" : p.health === "degraded" ? "amber" : p.health === "error" ? "red" : ""}`}>
                    <span className={`status-dot ${p.health}`} style={{ width: 6, height: 6, boxShadow: "none" }} />
                    {p.health === "healthy" ? "Ready" : p.health === "degraded" ? "Degraded" : p.health === "error" ? "Error" : "Not installed"}
                  </span>
                </div>

                <div className="provider-status-row">
                  <span className="label">Installation</span>
                  <span className="value">{p.installed ? (p.version ? `v${p.version}` : "installed (version unknown)") : "not detected"}</span>
                </div>
                <div className="provider-status-row">
                  <span className="label">Authentication</span>
                  <span className="value" style={{ color: p.authStatus === "authenticated" ? "#6ee7b7" : p.authStatus === "not-authenticated" ? "#fcd34d" : undefined }}>
                    {authLabel(p)}
                  </span>
                </div>
                <div className="provider-status-row">
                  <span className="label">Executable</span>
                  <span className="value" title={p.resolvedPath ?? p.executable}>{p.resolvedPath ?? p.executable ?? "—"}</span>
                </div>
                <div className="provider-status-row">
                  <span className="label">Config location</span>
                  <span className="value" title={p.configPath ?? ""}>{p.configPath ?? "—"}</span>
                </div>
                <div className="provider-status-row">
                  <span className="label">History</span>
                  <span className="value">{p.capabilities.history ? (p.historyAvailable ? `${p.historyCount} conversations discovered` : "no local history yet") : "not supported by provider"}</span>
                </div>
                <div className="provider-status-row">
                  <span className="label">Last checked</span>
                  <span className="value">{p.lastChecked ? relativeTime(Date.parse(p.lastChecked)) : "never"}</span>
                </div>

                <div className="capability-chips">
                  {Object.entries(p.capabilities).map(([key, on]) => (
                    <span key={key} className={`cap-chip ${on ? "on" : "off"}`} title={`${CAPABILITY_LABELS[key] ?? key}: ${on ? "supported" : "not supported"}`}>
                      {CAPABILITY_LABELS[key] ?? key}
                    </span>
                  ))}
                </div>

                {p.limitations.map((l, i) => (
                  <div className="limitation" key={i}>
                    {l}
                  </div>
                ))}

                {p.lastError && !p.installed && (
                  <div className="tiny muted" style={{ marginTop: 7 }}>
                    {p.lastError}
                  </div>
                )}

                {isEditing && (
                  <div style={{ marginTop: 11 }}>
                    <label className="form-label">Executable name or absolute path</label>
                    <div className="flex">
                      <input
                        className="input mono"
                        style={{ fontSize: 11.5 }}
                        value={execValue}
                        onChange={(e) => setExecValue(e.target.value)}
                        placeholder={p.id === "custom" ? "/usr/local/bin/my-agent" : p.executable || "/path/to/cli"}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") runDetect(p.id, execValue);
                          if (e.key === "Escape") setEditingExec(null);
                        }}
                      />
                      <button className="btn btn-sm btn-primary" onClick={() => runDetect(p.id, execValue)} disabled={detecting === p.id}>
                        {detecting === p.id ? <span className="spinner" /> : "Save"}
                      </button>
                    </div>
                    <div className="form-hint">Leave empty to use auto-detection from your PATH.</div>
                  </div>
                )}

                <div className="card-actions">
                  <button className="btn btn-sm btn-primary" onClick={() => runDetect(p.id)} disabled={detecting === p.id}>
                    {detecting === p.id ? <span className="spinner" /> : <Icon name="refresh" size={12} />}
                    {p.installed ? "Verify" : "Detect"}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      setEditingExec(isEditing ? null : p.id);
                      setExecValue(p.resolvedPath ?? (p.id === "custom" ? "" : p.executable ?? ""));
                    }}
                  >
                    <Icon name="edit" size={12} /> Configure path
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => openConfig(p)} title="Open config directory">
                    <Icon name="folder" size={12} /> Config
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => launchInteractive(p)} disabled={!p.installed} title="Start the provider's native interactive CLI in the terminal">
                    <Icon name="terminal" size={12} /> Launch CLI
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setLogsOpen(logsOpen === p.id ? null : p.id)} title="View integration logs">
                    <Icon name="file" size={12} /> Logs
                  </button>
                  {p.docsUrl && (
                    <button className="btn btn-sm btn-ghost" onClick={() => hasBridge() && bridge().providers.openDocs(p.id)} title="Open provider documentation">
                      <Icon name="external" size={12} /> Docs
                    </button>
                  )}
                </div>

                {logsOpen === p.id && (
                  <div style={{ marginTop: 10 }}>
                    <div className="form-label">Integration logs</div>
                    <div className="logs-box">
                      {logs ? (
                        <>
                          {logs.logs.length === 0 && <div className="muted">No run logs yet for this provider.</div>}
                          {logs.logs.map((l, i) => (
                            <div key={i}>
                              <span style={{ color: "var(--text-3)" }}>{new Date(l.at).toLocaleTimeString()}</span> {l.line}
                            </div>
                          ))}
                        </>
                      ) : (
                        "Loading…"
                      )}
                    </div>
                    <div className="form-hint">API keys and passwords are never written to logs. Stderr is truncated and scrubbed to line-level diagnostics.</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="panel-card" style={{ marginTop: 20 }}>
          <div className="panel-card-title">
            <Icon name="alert" size={12} /> Integration approach & honest limitations
          </div>
          <div className="tiny muted" style={{ lineHeight: 1.7 }}>
            Each provider is an independent adapter with its own verified CLI invocation (stdin/stdout streaming, JSON/NDJSON where the CLI supports it) and its own read-only history reader.
            Providers that do not expose a public history interface (Cursor) or resume mechanism (Aider) are marked accordingly — MultiAgent never fabricates history or writes to undocumented provider databases.
            Imported conversations retain their original provider session ID and raw metadata alongside a normalized message view.
          </div>
        </div>
      </div>
    </div>
  );
}
