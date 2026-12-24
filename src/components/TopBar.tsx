"use client";

import { useApp, useActiveProvider } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { basename } from "@/lib/format";

export function TopBar() {
  const view = useApp((s) => s.view);
  const provider = useActiveProvider();
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const paletteOpen = useApp((s) => s.setPaletteOpen);
  const rightPanelOpen = useApp((s) => s.rightPanelOpen);
  const toggleRightPanel = useApp((s) => s.toggleRightPanel);
  const terminalOpen = useApp((s) => s.terminalOpen);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const sidebarCollapsed = useApp((s) => s.sidebarCollapsed);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const refreshProviders = useApp((s) => s.refreshProviders);
  const providersLoading = useApp((s) => s.providersLoading);

  const titles: Record<string, { title: string; sub: string }> = {
    workspace: { title: provider?.name ?? "Workspace", sub: provider?.tagline ?? "" },
    history: { title: "Unified History", sub: "Every conversation from every agent in one place" },
    projects: { title: "Projects", sub: "Workspaces shared across agents" },
    providers: { title: "Agent Providers", sub: "Installation, authentication, capabilities & health" },
  };
  const t = titles[view];

  return (
    <header className="topbar" style={{ paddingLeft: sidebarCollapsed ? 78 : 18 }}>
      <div className="topbar-title" style={{ minWidth: 0 }}>
        {view === "workspace" && provider && <ProviderGlyph provider={provider} size="sm" status={provider.health} />}
        <div style={{ minWidth: 0 }}>
          <div className="topbar-provider">{t.title}</div>
          <div className="topbar-tagline">{t.sub}</div>
        </div>
      </div>
      <div className="topbar-spacer" />
      {view !== "providers" && (
        <div className="segmented" title="Active project — shared by all agents">
          <Icon name="folder" size={13} style={{ marginLeft: 6, color: "var(--text-2)" }} />
          <select
            className="select-chip"
            style={{ border: "none", background: "transparent", backgroundImage: "none", padding: "4px 6px", maxWidth: 190, fontWeight: 600 }}
            value={activeProjectId ?? ""}
            onChange={(e) => setActiveProject(e.target.value || null)}
            aria-label="Active project"
          >
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {basename(p.directory)}
              </option>
            ))}
          </select>
        </div>
      )}
      <button className="btn btn-sm" onClick={() => paletteOpen(true)} title="Global search & commands (⌘K)">
        <Icon name="search" size={13} />
        Search
        <span className="kbd-hint">⌘K</span>
      </button>
      <button
        className="icon-btn"
        onClick={() => refreshProviders()}
        title="Detect providers & refresh history"
        style={{ opacity: providersLoading ? 0.5 : 1 }}
      >
        <Icon name="refresh" size={15} className={providersLoading ? "spin" : ""} />
      </button>
      {view === "workspace" && (
        <>
          <button className={`icon-btn ${terminalOpen ? "active" : ""}`} onClick={() => toggleTerminal()} title="Toggle terminal (⌘`)">
            <Icon name="terminal" size={15} />
          </button>
          <button className={`icon-btn ${rightPanelOpen ? "active" : ""}`} onClick={toggleRightPanel} title="Toggle context panel (⌘⇧B)">
            <Icon name="panel" size={15} />
          </button>
        </>
      )}
      {view !== "workspace" && (
        <button className={`icon-btn ${sidebarCollapsed ? "active" : ""}`} onClick={toggleSidebar} title="Toggle sidebar">
          <Icon name="sidebar" size={15} />
        </button>
      )}
    </header>
  );
}
