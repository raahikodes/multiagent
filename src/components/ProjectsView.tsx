"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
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
    for (const c of all) if (c.projectPath) counts[c.projectPath] = (counts[c.projectPath] ?? 0) + 1;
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
    if (dir) setEditing((e) => ({ ...(e ?? {}), directory: dir, name: e?.name || dir.split("/").filter(Boolean).pop() || "" }));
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
    <div className="flex-1 overflow-y-auto px-gutter-xl py-gutter-xl">
      <div className="max-w-[1180px] mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-gutter-lg mb-gutter-lg">
          <div>
            <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-light-on-surface mb-1">Projects</h1>
            <p className="font-body text-body-md text-light-on-surface-variant max-w-2xl">
              One working directory, many agents. Each provider keeps its own auth, configuration and session state — only the project context is shared.
            </p>
          </div>
          <button type="button" onClick={openNew} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors">
            <Ms name="add" className="text-[18px]" />
            Add project
          </button>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-light-outline-variant p-12 text-center">
            <div className="w-12 h-12 rounded bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-primary mb-3">
              <Ms name="folder_open" className="text-[24px]" />
            </div>
            <div className="font-title text-title-md text-light-on-surface mb-1">No projects yet</div>
            <p className="font-body text-body-sm text-light-on-surface-variant mb-4">Add a project directory to share it across OpenCode, Codex, Antigravity, Claude Code, Gemini, Aider and more.</p>
            <button type="button" onClick={openNew} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg">
              <Ms name="add" className="text-[18px]" /> Add your first project
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-md">
            {projects.map((p) => {
              const preferred = providers.find((x) => x.id === p.preferredProvider);
              const changes = p.vcs?.changes?.length ?? 0;
              const convCount = convCounts[p.directory] ?? 0;
              const isActive = p.id === activeProjectId;
              return (
                <div key={p.id} className={`rounded-lg border p-gutter-lg flex flex-col gap-2 transition-colors ${isActive ? "border-light-primary bg-light-surface-container-lowest shadow-surface" : "border-light-outline-variant bg-light-surface-container-lowest"}`}>
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-lg bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-primary shrink-0">
                      <Ms name="folder_open" className="text-[20px]" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <div className="font-title text-title-md text-light-on-surface truncate">{p.name}</div>
                        {isActive && <span className="px-1.5 py-0.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-[10px]">Active</span>}
                      </div>
                      <div className="font-mono text-mono-sm text-light-on-surface-variant truncate" title={p.directory}>
                        {shortPath(p.directory)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 mt-1">
                    <div className="flex items-center gap-2">
                      <Ms name="account_tree" className="text-[15px] text-light-outline w-[92px] shrink-0" />
                      <span className="font-mono text-mono-sm text-light-on-surface truncate">{p.vcs?.branch ?? "not a git repo"}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Ms name="difference" className="text-[15px] text-light-outline w-[92px] shrink-0" />
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {p.vcs?.branch ? (changes ? `${changes} uncommitted file${changes > 1 ? "s" : ""}` : "working tree clean") : "—"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Ms name="chat_bubble" className="text-[15px] text-light-outline w-[92px] shrink-0" />
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">{convCount} conversations across all agents</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Ms name="hub" className="text-[15px] text-light-outline w-[92px] shrink-0" />
                      <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface truncate">
                        {preferred && <ProviderLogo id={preferred.id} name={preferred.name} className="w-3.5 h-3.5" />}
                        {preferred?.name ?? p.preferredProvider}
                      </span>
                    </div>
                  </div>

                  {p.instructions && (
                    <div className="rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface-variant line-clamp-2" title={p.instructions}>
                      {p.instructions}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {providers
                      .filter((x) => x.installed)
                      .map((x) => (
                        <button
                          key={x.id}
                          type="button"
                          title={`Open ${x.name} in this project`}
                          onClick={() => openInProject(p, x.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary hover:bg-light-surface-container-low font-label text-[11px] text-light-on-surface-variant hover:text-light-on-surface transition-colors"
                        >
                          <ProviderLogo id={x.id} name={x.name} className="w-3 h-3" />
                          {x.name}
                        </button>
                      ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-3 border-t border-light-outline-variant">
                    <button type="button" onClick={() => openInProject(p)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm">
                      <Ms name="play_arrow" className="text-[15px]" />
                      Open workspace
                    </button>
                    <button type="button" onClick={() => viewConversations(p)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface">
                      <Ms name="chat_bubble" className="text-[14px]" />
                      Conversations{convCount > 0 ? ` (${convCount})` : ""}
                    </button>
                    <button type="button" onClick={() => setEditing(p)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-sm text-light-on-surface">
                      <Ms name="edit" className="text-[14px]" />
                      Edit
                    </button>
                    <button
                      type="button"
                      title="Reveal in Finder"
                      onClick={() => hasBridge() && bridge().shell.openPath(p.directory)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface-variant"
                    >
                      <Ms name="open_in_new" className="text-[15px]" />
                    </button>
                    <button
                      type="button"
                      title="Remove project"
                      onClick={() => {
                        if (window.confirm(`Remove project "${p.name}" from MultiAgent? Files on disk are not touched.`)) removeProject(p.id);
                      }}
                      className="ml-auto inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container text-light-on-surface-variant hover:text-light-error"
                    >
                      <Ms name="delete" className="text-[15px]" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center bg-light-inverse-surface/35 p-gutter-lg pt-[8vh] animate-fade-up" onClick={() => setEditing(null)}>
          <div className="w-full max-w-[560px] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 px-gutter-lg py-gutter-md border-b border-light-outline-variant">
              <Ms name="folder_open" className="text-[20px] text-light-primary" />
              <div className="font-headline text-headline-md text-light-on-surface flex-1">{editing.id ? "Edit project" : "Add project"}</div>
              <button type="button" onClick={() => setEditing(null)} className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container">
                <Ms name="close" className="text-[18px]" />
              </button>
            </div>
            <div className="p-gutter-lg flex flex-col gap-gutter-md overflow-y-auto">
              <label className="block">
                <span className="block font-label text-label-lg text-light-on-surface mb-1">Project name</span>
                <input
                  value={editing.name ?? ""}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="My SaaS Application"
                  className="w-full px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
              </label>
              <div>
                <label className="block font-label text-label-lg text-light-on-surface mb-1">Working directory</label>
                <div className="flex items-center gap-2">
                  <input
                    value={editing.directory ?? ""}
                    onChange={(e) => setEditing({ ...editing, directory: e.target.value })}
                    placeholder="/path/to/project"
                    className="flex-1 px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-mono text-mono-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
                  />
                  <button type="button" onClick={pickDirectory} className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-lg text-light-on-surface">
                    <Ms name="folder_open" className="text-[17px]" /> Browse
                  </button>
                </div>
                <p className="mt-1 font-body text-[11.5px] text-light-on-surface-variant">All agents run in this directory by default. Sessions created by each CLI remain isolated in their own state directories.</p>
              </div>
              <label className="block">
                <span className="block font-label text-label-lg text-light-on-surface mb-1">Preferred agent</span>
                <select
                  value={editing.preferredProvider ?? "opencode"}
                  onChange={(e) => setEditing({ ...editing, preferredProvider: e.target.value as ProviderId })}
                  className="relay-select w-full px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.installed ? "" : "(not installed)"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block font-label text-label-lg text-light-on-surface mb-1">Project instructions</span>
                <textarea
                  value={editing.instructions ?? ""}
                  onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                  placeholder="Conventions, build/test commands, architectural notes… (used as explicit context when handing off between agents)"
                  className="w-full min-h-[84px] px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary resize-y"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 px-gutter-lg py-gutter-md border-t border-light-outline-variant">
              <button type="button" onClick={() => setEditing(null)} className="px-gutter-md py-gutter-sm rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-lg">
                Cancel
              </button>
              <button type="button" onClick={submit} className="px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg">
                {editing.id ? "Save changes" : "Add project"}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingConvs && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center bg-light-inverse-surface/35 p-gutter-lg pt-[8vh] animate-fade-up" onClick={() => setViewingConvs(null)}>
          <div className="w-full max-w-[620px] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay flex flex-col overflow-hidden max-h-[80vh]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 px-gutter-lg py-gutter-md border-b border-light-outline-variant">
              <Ms name="chat_bubble" className="text-[20px] text-light-primary" />
              <div className="font-headline text-headline-md text-light-on-surface flex-1">
                {viewingConvs.project.name} · {viewingConvs.items.length} conversation{viewingConvs.items.length === 1 ? "" : "s"}
              </div>
              <button type="button" onClick={() => setViewingConvs(null)} className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container">
                <Ms name="close" className="text-[18px]" />
              </button>
            </div>
            <div className="p-gutter-md overflow-y-auto flex-1">
              {viewingConvs.items.length === 0 ? (
                <div className="p-10 text-center font-body text-body-sm text-light-on-surface-variant rounded border border-dashed border-light-outline-variant">No conversations recorded for this directory yet.</div>
              ) : (
                viewingConvs.items.map((c) => {
                  const p = providers.find((x) => x.id === c.providerId);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setViewingConvs(null);
                        openConversation(c);
                      }}
                      className="w-full flex items-center gap-2.5 p-2.5 mb-1.5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary text-left transition-colors"
                    >
                      <span className="w-8 h-8 rounded bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface-variant shrink-0">
                        {p && <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="font-label text-label-lg text-light-on-surface truncate">{c.title}</div>
                        <div className="font-label text-[11px] text-light-on-surface-variant flex items-center gap-2.5 flex-wrap">
                          <span>{p?.name}</span>
                          <span>updated {relativeTime(c.updatedAt)}</span>
                          <span>{c.messageCount} messages</span>
                          {c.tokens?.input || c.tokens?.output ? <span>{formatTokens((c.tokens.input ?? 0) + (c.tokens.output ?? 0))} tokens</span> : null}
                        </div>
                      </div>
                      <Ms name="arrow_forward" className="text-[16px] text-light-outline" />
                    </button>
                  );
                })
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-gutter-lg py-gutter-md border-t border-light-outline-variant">
              <button
                type="button"
                onClick={() => {
                  const p = viewingConvs.project;
                  setViewingConvs(null);
                  openInProject(p);
                }}
                className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg"
              >
                <Ms name="play_arrow" className="text-[17px]" /> Open project workspace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
