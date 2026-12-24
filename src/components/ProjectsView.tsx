"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { formatTokens, relativeTime, shortPath } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Conversation, Project, ProviderId } from "@/shared/types";

export function ProjectsView() {
  const projects = useApp((s) => s.projects);
  const providers = useApp((s) => s.providers);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const saveProject = useApp((s) => s.saveProject);
  const removeProject = useApp((s) => s.removeProject);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const setActiveProvider = useApp((s) => s.setActiveProvider);
  const setView = useApp((s) => s.setView);
  const refreshProjects = useApp((s) => s.refreshProjects);
  const openConversation = useApp((s) => s.openConversation);
  const pushToast = useApp((s) => s.pushToast);

  const [convCounts, setConvCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const [viewingConvs, setViewingConvs] = useState<{ project: Project; items: Conversation[] } | null>(null);
  const [allConvs, setAllConvs] = useState<Conversation[]>([]);

  const loadConvs = async () => {
    if (!hasBridge()) return;
    const all: Conversation[] = await bridge().history.all();
    setAllConvs(all);
    const counts: Record<string, number> = {};
    for (const c of all) {
      if (c.projectPath) counts[c.projectPath] = (counts[c.projectPath] ?? 0) + 1;
    }
    setConvCounts(counts);
  };

  useEffect(() => {
    loadConvs();
    refreshProjects();
  }, []);

  const openNew = () => setEditing({ name: "", directory: "", preferredProvider: useApp.getState().activeProvider, instructions: "" });

  const pickDirectory = async () => {
    if (!hasBridge()) return;
    const dir = await bridge().dialog.pickDirectory();
    if (dir) {
      setEditing((e) => ({ ...(e ?? {}), directory: dir, name: e?.name || dir.split("/").filter(Boolean).pop() || "" }));
    }
  };

  const submit = async () => {
    if (!editing?.name?.trim() || !editing?.directory?.trim()) {
      pushToast("Project name and directory are required", "error");
      return;
    }
    const saved = await saveProject({
      id: editing.id,
      name: editing.name.trim(),
      directory: editing.directory.trim(),
      preferredProvider: editing.preferredProvider || "opencode",
      instructions: editing.instructions || "",
    });
    setEditing(null);
    if (saved) {
      setActiveProject(saved.id);
      loadConvs();
    }
  };

  const openInProject = (p: Project, providerId?: ProviderId) => {
    setActiveProject(p.id);
    setActiveProvider(providerId || p.preferredProvider || "opencode");
    setView("workspace");
    useApp.getState().newConversation();
  };

  const viewConversations = (p: Project) => {
    const items = allConvs.filter((c) => c.projectPath === p.directory).sort((a, b) => b.updatedAt - a.updatedAt);
    setViewingConvs({ project: p, items });
  };

  return (
    <div className="view-scroll">
      <div className="view-inner">
        <div className="view-header">
          <div>
            <h1 className="view-title">Projects</h1>
            <p className="view-subtitle">
              One working directory, many agents. Each provider keeps its own auth, configuration and session state — only the project context is shared.
            </p>
          </div>
          <button className="btn btn-primary" onClick={openNew}>
            <Icon name="plus" size={14} />
            Add project
          </button>
        </div>

        {projects.length === 0 ? (
          <div className="empty-list">
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-1)", marginBottom: 6 }}>No projects yet</div>
            Add a project directory to share it across OpenCode, Codex, Antigravity, Claude Code, Gemini, Aider and more.
            <div style={{ marginTop: 14 }}>
              <button className="btn btn-primary" onClick={openNew}>
                <Icon name="plus" size={14} /> Add your first project
              </button>
            </div>
          </div>
        ) : (
          <div className="card-grid">
            {projects.map((p) => {
              const preferred = providers.find((x) => x.id === p.preferredProvider);
              const changes = p.vcs?.changes?.length ?? 0;
              const convCount = convCounts[p.directory] ?? 0;
              return (
                <div key={p.id} className={`card ${p.id === activeProjectId ? "highlight" : ""}`}>
                  <div className="card-head">
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 11,
                        background: "linear-gradient(135deg, rgba(124,92,255,.25), rgba(34,211,238,.12))",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Icon name="folder" size={18} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="card-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {p.name}
                      </div>
                      <div className="card-sub mono" title={p.directory} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {shortPath(p.directory)}
                      </div>
                    </div>
                    {p.id === activeProjectId && <span className="pill violet">Active</span>}
                  </div>

                  <div className="provider-status-row">
                    <span className="label">Git branch</span>
                    <span className="value">{p.vcs?.branch ?? "not a git repo"}</span>
                  </div>
                  <div className="provider-status-row">
                    <span className="label">Changes</span>
                    <span className="value">
                      {p.vcs?.branch ? (changes ? `${changes} uncommitted file${changes > 1 ? "s" : ""}` : "working tree clean") : "—"}
                    </span>
                  </div>
                  <div className="provider-status-row">
                    <span className="label">Remote</span>
                    <span className="value" title={p.vcs?.remote ?? ""}>{p.vcs?.remote ?? "—"}</span>
                  </div>
                  <div className="provider-status-row">
                    <span className="label">Conversations</span>
                    <span className="value">{convCount} across all agents</span>
                  </div>
                  <div className="provider-status-row">
                    <span className="label">Preferred agent</span>
                    <span className="value flex" style={{ fontFamily: "inherit" }}>
                      {preferred && <ProviderGlyph provider={preferred} size="sm" />}
                      {preferred?.name ?? p.preferredProvider}
                    </span>
                  </div>

                  {p.instructions && (
                    <div className="limitation" style={{ color: "var(--text-1)", background: "rgba(255,255,255,.03)", borderColor: "var(--border)" }}>
                      {p.instructions.slice(0, 180)}
                      {p.instructions.length > 180 ? "…" : ""}
                    </div>
                  )}

                  <div className="capability-chips">
                    {providers
                      .filter((x) => x.installed && x.id !== "custom")
                      .map((x) => (
                        <button
                          key={x.id}
                          className="filter-chip"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          title={`Open ${x.name} in this project`}
                          onClick={() => openInProject(p, x.id)}
                        >
                          <ProviderGlyph provider={x} size="sm" />
                          {x.name}
                        </button>
                      ))}
                  </div>

                  <div className="card-actions">
                    <button className="btn btn-sm btn-primary" onClick={() => openInProject(p)}>
                      <Icon name="play" size={11} />
                      Open workspace
                    </button>
                    <button className="btn btn-sm" onClick={() => viewConversations(p)}>
                      <Icon name="message" size={12} />
                      Conversations {convCount > 0 ? `(${convCount})` : ""}
                    </button>
                    <button className="btn btn-sm" onClick={() => setEditing(p)}>
                      <Icon name="edit" size={12} />
                      Edit
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      title="Reveal in Finder"
                      onClick={() => hasBridge() && bridge().shell.openPath(p.directory)}
                    >
                      <Icon name="external" size={12} />
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => {
                        if (window.confirm(`Remove project "${p.name}" from MultiAgent? Files on disk are not touched.`)) removeProject(p.id);
                      }}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <Icon name="projects" size={17} />
              <div className="modal-title">{editing.id ? "Edit project" : "Add project"}</div>
              <button className="icon-btn" onClick={() => setEditing(null)}>
                <Icon name="close" size={15} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-row">
                <label className="form-label">Project name</label>
                <input className="input" value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="My SaaS Application" />
              </div>
              <div className="form-row">
                <label className="form-label">Working directory</label>
                <div className="flex">
                  <input className="input" value={editing.directory ?? ""} onChange={(e) => setEditing({ ...editing, directory: e.target.value })} placeholder="/path/to/project" />
                  <button className="btn" onClick={pickDirectory}>
                    <Icon name="folder" size={13} /> Browse
                  </button>
                </div>
                <div className="form-hint">All agents run in this directory by default. Sessions created by each CLI remain isolated in their own state directories.</div>
              </div>
              <div className="form-row">
                <label className="form-label">Preferred agent</label>
                <select
                  className="select-chip"
                  style={{ width: "100%", padding: "8px 26px 8px 10px" }}
                  value={editing.preferredProvider ?? "opencode"}
                  onChange={(e) => setEditing({ ...editing, preferredProvider: e.target.value as ProviderId })}
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.installed ? "" : "(not installed)"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <label className="form-label">Project instructions</label>
                <textarea
                  className="textarea"
                  value={editing.instructions ?? ""}
                  onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                  placeholder="Conventions, build/test commands, architectural notes… (used as explicit context when handing off between agents)"
                />
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={submit}>
                {editing.id ? "Save changes" : "Add project"}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingConvs && (
        <div className="modal-backdrop" onClick={() => setViewingConvs(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <Icon name="message" size={17} />
              <div className="modal-title">
                {viewingConvs.project.name} · {viewingConvs.items.length} conversation{viewingConvs.items.length === 1 ? "" : "s"}
              </div>
              <button className="icon-btn" onClick={() => setViewingConvs(null)}>
                <Icon name="close" size={15} />
              </button>
            </div>
            <div className="modal-body">
              {viewingConvs.items.length === 0 ? (
                <div className="empty-list">No conversations recorded for this directory yet.</div>
              ) : (
                viewingConvs.items.map((c) => {
                  const p = providers.find((x) => x.id === c.providerId);
                  return (
                    <div
                      key={c.id}
                      className="conv-card"
                      onClick={() => {
                        setViewingConvs(null);
                        openConversation(c);
                      }}
                    >
                      {p && <ProviderGlyph provider={p} size="sm" />}
                      <div className="conv-card-main">
                        <div className="conv-card-title" style={{ fontSize: 12.5 }}>
                          <span className="title-text">{c.title}</span>
                        </div>
                        <div className="conv-card-meta">
                          <span>{p?.name}</span>
                          <span>updated {relativeTime(c.updatedAt)}</span>
                          <span>{c.messageCount} messages</span>
                          {(c.tokens?.input || c.tokens?.output) ? <span>{formatTokens((c.tokens.input ?? 0) + (c.tokens.output ?? 0))} tokens</span> : null}
                        </div>
                      </div>
                      <Icon name="handoff" size={13} />
                    </div>
                  );
                })
              )}
            </div>
            <div className="modal-foot">
              <button
                className="btn btn-primary"
                onClick={() => {
                  const p = viewingConvs.project;
                  setViewingConvs(null);
                  openInProject(p);
                }}
              >
                <Icon name="play" size={12} /> Open project workspace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
