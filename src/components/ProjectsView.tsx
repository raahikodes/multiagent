"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { relativeTime, shortPath } from "@/lib/format";
import type { Project, ProviderId } from "@/shared/types";

export function ProjectsView() {
  const projects = useApp((s) => s.projects);
  const providers = useApp((s) => s.providers);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const saveProject = useApp((s) => s.saveProject);
  const removeProject = useApp((s) => s.removeProject);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const refreshProjects = useApp((s) => s.refreshProjects);
  const pushToast = useApp((s) => s.pushToast);

  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "git" | "folder">("all");
  const [rescannedAt, setRescannedAt] = useState(Date.now());

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  const installed = providers.filter((p) => p.installed);
  const attachedNames = installed.map((p) => p.name).join(", ") || "None";
  const lastChecked = useMemo(() => {
    const times = providers.map((p) => (p.lastChecked ? Date.parse(p.lastChecked) : 0)).filter(Boolean);
    return times.length ? Math.max(...times) : rescannedAt;
  }, [providers, rescannedAt]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
  const isGitProject = (p: Project) => p.vcs?.isRepo === true || Boolean(p.vcs?.branch);
  const activeIsRepo = activeProject ? isGitProject(activeProject) : false;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      const repo = isGitProject(p);
      if (q && !`${p.name} ${p.directory} ${repo ? "git repository repo" : "folder"} ${p.vcs?.branch ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter === "git" && !repo) return false;
      if (filter === "folder" && repo) return false;
      return true;
    });
  }, [projects, query, filter]);

  const openShell = (p: Project) => {
    setActiveProject(p.id);
    useApp.getState().launchTerminal({ kind: "shell", cwd: p.directory });
  };

  const openDiff = (p: Project) => {
    setActiveProject(p.id);
    useApp.getState().setWorkspaceTab("diff");
    useApp.getState().setView("workspace");
  };

  const openSourceControl = (p: Project) => {
    setActiveProject(p.id);
    useApp.getState().setRightTab("source");
    useApp.getState().setView("workspace");
  };

  const rescan = async () => {
    await refreshProjects();
    setRescannedAt(Date.now());
    pushToast(`Rescanned — ${projects.length} project${projects.length === 1 ? "" : "s"} tracked`, "success");
  };

  const pickDirectory = async () => {
    const dir = await window.multiagent.dialog.pickDirectory();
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
      setRescannedAt(Date.now());
    }
  };

  const newProject = () => setEditing({ name: "", directory: "", preferredProvider: useApp.getState().activeProvider, instructions: "" });

  return (
    <div className="flex-1 overflow-y-auto px-gutter-xl py-gutter-lg flex flex-col gap-gutter-lg min-w-0">
      {/* Section Header */}
      <div className="-mx-gutter-xl -mt-gutter-lg px-gutter-xl py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-md shrink-0">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <h1 className="font-title text-title-md text-light-on-surface">Projects &amp; Workspaces</h1>
          <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant shrink-0">
            <span className="font-mono text-mono-sm tabular-nums">{projects.length} project{projects.length === 1 ? "" : "s"}</span>
          </span>
        </div>
        <div className="flex items-center gap-gutter-xs shrink-0">
          <button type="button" onClick={rescan} className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors">
            <Ms name="refresh" className="text-[14px]" />
            <span className="font-label text-label-sm">Rescan</span>
          </button>
          <button type="button" onClick={newProject} className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors">
            <Ms name="create_new_folder" className="text-[14px]" />
            <span className="font-label text-label-sm">Add project</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Row */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Ms name="search" className="text-[14px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects or paths..."
            aria-label="Filter projects"
            className="w-full pl-8 pr-2 py-1.5 rounded bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary/30 focus:border-light-primary"
          />
        </div>
        <div className="inline-flex items-center p-0.5 rounded bg-light-surface-container-low gap-0.5">
          {[
            { key: "all" as const, label: "All" },
            { key: "git" as const, label: "Git repos" },
            { key: "folder" as const, label: "Folders" },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-gutter-sm py-1 rounded font-label text-label-sm transition-colors ${
                filter === f.key ? "bg-light-surface-container-lowest text-light-on-surface" : "text-light-on-surface-variant hover:text-light-on-surface"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {activeProject ? (
        <>
          {/* Active Workspace Card */}
          <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-start justify-between gap-gutter-md">
              <div className="flex items-start gap-gutter-md min-w-0">
                <div className="w-9 h-9 rounded bg-light-surface-container text-light-primary flex items-center justify-center shrink-0">
                  <Ms name={activeIsRepo ? "folder_git" : "folder"} className="text-[16px]" />
                </div>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-gutter-sm flex-wrap">
                    <h2 className="font-headline text-headline-md text-light-on-surface">{activeProject.name}</h2>
                    <span className="inline-flex items-center gap-1 px-gutter-xs py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">Active</span>
                  </div>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant break-all">{shortPath(activeProject.directory)}</span>
                </div>
              </div>
              <div className="flex items-center gap-gutter-xs shrink-0">
                <button
                  type="button"
                  onClick={() => openShell(activeProject)}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors"
                >
                  <Ms name="terminal" className="text-[14px]" />
                  <span>Open Shell</span>
                </button>
                {activeIsRepo ? (
                  <button
                    type="button"
                    onClick={() => openDiff(activeProject)}
                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors"
                  >
                    <Ms name="difference" className="text-[14px]" />
                    <span>View Diff</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openSourceControl(activeProject)}
                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors"
                  >
                    <Ms name="folder" className="text-[14px]" />
                    <span>Open Folder</span>
                  </button>
                )}
              </div>
            </div>

            <div className={`pt-gutter-sm border-t border-light-outline-variant grid gap-gutter-md ${activeIsRepo ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
              {activeIsRepo ? (
                <>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant">Branch</span>
                    <span className="font-mono text-mono-sm text-light-on-surface">{activeProject.vcs?.branch ?? "—"}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant">Working tree</span>
                    {activeProject.vcs?.dirty ? (
                      <span className="font-label text-label-sm text-warning tabular-nums">{activeProject.vcs.changes?.length ?? 0} changed files</span>
                    ) : (
                      <span className="font-label text-label-sm text-success">Clean</span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-sm text-light-on-surface-variant">Type</span>
                  <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface">
                    <Ms name="folder" className="text-[13px] text-light-on-surface-variant" /> Local folder
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-light-on-surface-variant">Attached CLIs</span>
                <span className="font-label text-label-sm text-light-on-surface truncate" title={attachedNames}>
                  {attachedNames}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-light-on-surface-variant">Last synced</span>
                <span className="font-label text-label-sm text-light-on-surface tabular-nums">{relativeTime(lastChecked)}</span>
              </div>
            </div>
          </section>

          {/* Repositories Grid */}
          <section className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h3 className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">Projects</h3>
              <span className="font-label text-label-sm text-light-on-surface-variant">Click to switch workspace</span>
            </div>
            {filtered.length === 0 ? (
              <div className="rounded-md border border-dashed border-light-outline-variant p-8 text-center">
                <Ms name="folder_open" className="text-[26px] text-light-outline" />
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">No projects match this filter.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
                {filtered.map((p) => {
                  const active = p.id === activeProject.id;
                  const changes = p.vcs?.changes?.length ?? 0;
                  const repo = isGitProject(p);
                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveProject(p.id)}
                      onKeyDown={(e) => e.key === "Enter" && setActiveProject(p.id)}
                      className={`group rounded-md bg-light-surface-container-lowest border p-gutter-md flex flex-col gap-gutter-sm hover:border-light-primary transition-colors cursor-pointer ${
                        active ? "border-light-primary/40" : "border-light-outline-variant"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <div className="flex items-center gap-gutter-sm min-w-0">
                          <Ms name={repo ? "folder_git" : "folder"} className={`text-[15px] shrink-0 ${active ? "text-light-primary" : "text-light-on-surface-variant"}`} />
                          <span className="font-title text-title-md text-light-on-surface truncate">{p.name}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {repo ? (
                            <span className="font-mono text-mono-sm px-gutter-xs py-0.5 rounded bg-light-surface-container-low text-light-on-surface-variant max-w-[110px] truncate">{p.vcs?.branch ?? "git"}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-gutter-xs py-0.5 rounded bg-light-surface-container text-light-on-surface-variant font-label text-label-sm">
                              <Ms name="folder" className="text-[12px]" /> Folder
                            </span>
                          )}
                          <button type="button" title="Edit project" className="p-0.5 rounded text-light-on-surface-variant opacity-0 group-hover:opacity-100 hover:bg-light-surface-container hover:text-light-on-surface" onClick={(e) => { e.stopPropagation(); setEditing(p); }}>
                            <Ms name="edit" className="text-[14px]" />
                          </button>
                          <button
                            type="button"
                            title="Remove project"
                            className="p-0.5 rounded text-light-on-surface-variant opacity-0 group-hover:opacity-100 hover:bg-light-error-container hover:text-light-error"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (window.confirm(`Remove project "${p.name}" from MultiAgent? Files on disk are not touched.`)) removeProject(p.id);
                            }}
                          >
                            <Ms name="delete" className="text-[14px]" />
                          </button>
                        </div>
                      </div>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant break-all" title={p.directory}>
                        {shortPath(p.directory)}
                      </span>
                      <div className="pt-gutter-xs border-t border-light-outline-variant flex items-center justify-between gap-2 font-label text-label-sm">
                        {repo ? (
                          p.vcs?.dirty ? <span className="text-warning tabular-nums">{changes} changed files</span> : <span className="text-success">Clean working tree</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-light-on-surface-variant">
                            <Ms name="folder" className="text-[12px]" /> Not a Git repository
                          </span>
                        )}
                        <span className="text-light-on-surface-variant tabular-nums shrink-0">{relativeTime(p.updatedAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        <div className="rounded-md border border-dashed border-light-outline-variant p-12 text-center">
          <Ms name="folder_special" className="text-[28px] text-light-outline" />
          <h2 className="mt-2 font-headline text-headline-md text-light-on-surface">No projects yet</h2>
          <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">Add a local folder or Git repository to share it across your agent CLIs.</p>
          <button type="button" onClick={newProject} className="mt-4 inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg">
            <Ms name="create_new_folder" className="text-[14px]" /> Add project
          </button>
        </div>
      )}

      {/* Add / Edit Project Modal */}
      {editing && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center bg-light-on-surface/40 p-gutter-lg pt-[10vh]" onClick={() => setEditing(null)}>
          <div className="w-full max-w-md rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-xl flex flex-col gap-gutter-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">{editing.id ? "Edit Project" : "Add Project"}</h2>
              <button type="button" aria-label="Close" onClick={() => setEditing(null)} className="p-1 rounded text-light-on-surface-variant hover:text-light-on-surface">
                <Ms name="close" className="text-[16px]" />
              </button>
            </div>
            <div className="flex flex-col gap-gutter-md">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">Project Name</span>
                <input
                  value={editing.name ?? ""}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. MultiAgent"
                  className="rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary/30 focus:border-light-primary"
                />
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">Directory</span>
                <div className="flex items-center gap-2">
                  <input
                    value={editing.directory ?? ""}
                    onChange={(e) => setEditing({ ...editing, directory: e.target.value })}
                    placeholder="/path/to/project or folder"
                    className="flex-1 rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary/30 focus:border-light-primary"
                  />
                  <button type="button" onClick={pickDirectory} className="inline-flex items-center gap-1 px-gutter-sm py-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant text-label-sm font-label text-light-on-surface hover:bg-light-surface-container">
                    <Ms name="folder_open" className="text-[14px]" /> Browse
                  </button>
                </div>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">Preferred Agent</span>
                <select
                  value={editing.preferredProvider ?? "opencode"}
                  onChange={(e) => setEditing({ ...editing, preferredProvider: e.target.value as ProviderId })}
                  className="relay-select rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface focus:outline-none focus:border-light-primary"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.installed ? "" : "(not installed)"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">Project Instructions</span>
                <textarea
                  value={editing.instructions ?? ""}
                  onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                  placeholder="Conventions, build/test commands, architectural notes…"
                  className="min-h-[76px] rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary/30 focus:border-light-primary resize-y"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-gutter-sm">
              <button type="button" onClick={() => setEditing(null)} className="px-gutter-md py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant text-label-lg font-label text-light-on-surface hover:bg-light-surface-container">
                Cancel
              </button>
              <button type="button" onClick={submit} className="px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary text-label-lg font-label hover:bg-light-primary-container">
                {editing.id ? "Save Changes" : "Add Project"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
