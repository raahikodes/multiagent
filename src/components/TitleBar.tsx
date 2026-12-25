"use client";

import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";

export function TitleBar() {
  const platform = useApp((s) => s.platform);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const providers = useApp((s) => s.providers);
  const providersLoading = useApp((s) => s.providersLoading);
  const view = useApp((s) => s.view);
  const rightPanelOpen = useApp((s) => s.rightPanelOpen);
  const setView = useApp((s) => s.setView);
  const setPaletteOpen = useApp((s) => s.setPaletteOpen);
  const refreshProviders = useApp((s) => s.refreshProviders);
  const setAddCliOpen = useApp((s) => s.setAddCliOpen);
  const toggleRightPanel = useApp((s) => s.toggleRightPanel);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const sidebarCollapsed = useApp((s) => s.sidebarCollapsed);
  const theme = useApp((s) => s.theme);
  const toggleTheme = useApp((s) => s.toggleTheme);

  const project = projects.find((p) => p.id === activeProjectId);
  const projectIsRepo = project?.vcs?.isRepo === true;
  const installed = providers.filter((p) => p.installed).length;
  const iconBtn =
    "inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors duration-state-change ease-state-change";
  const smallBtn =
    "inline-flex items-center justify-center w-6 h-6 rounded transition-colors duration-state-change ease-state-change";

  return (
    <header
      className="h-11 border-b border-light-outline-variant bg-light-surface-container-lowest px-gutter-lg flex items-center justify-between gap-gutter-md shrink-0 titlebar-drag"
    >
      <div className="flex items-center gap-gutter-sm min-w-0 titlebar-no-drag">
        <button type="button" className="flex items-center gap-gutter-sm shrink-0" onClick={() => setView("workspace")} title="MultiAgent home">
          <span className="w-6 h-6 rounded-md bg-brand text-brand-foreground flex items-center justify-center">
            <Ms name="layers" className="text-[15px]" />
          </span>
          <span className="font-title text-title-md text-light-on-surface">MultiAgent</span>
        </button>

        <span className="text-light-outline-variant" aria-hidden="true">
          /
        </span>

        <button
          type="button"
          onClick={() => setView("projects")}
          className="flex items-center gap-gutter-xs px-gutter-xs py-0.5 rounded text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors min-w-0"
          title={project ? `${project.directory} — click to manage projects` : "Select or add a project"}
        >
          <Ms name={projectIsRepo ? "folder_git" : "folder_open"} className="text-[15px]" />
          <span className="font-label text-label-sm text-light-on-surface truncate max-w-[160px]">{project ? project.name : "Select project"}</span>
          {projectIsRepo && project?.vcs?.branch && (
            <>
              <span className="text-light-outline" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant truncate max-w-[120px]">{project.vcs.branch}</span>
            </>
          )}
        </button>

        <div className="hidden md:flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-success-container text-on-success-container shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
          <span className="font-label text-label-sm">{installed} CLI{installed === 1 ? "" : "s"} ready</span>
        </div>
      </div>

      <div className="flex items-center gap-gutter-xs shrink-0 titlebar-no-drag">
        <button type="button" title="Search workspace (⌘K)" aria-label="Search workspace" className={iconBtn} onClick={() => setPaletteOpen(true)}>
          <Ms name="search" className="text-[16px]" />
        </button>
        <button type="button" title="Sync local CLIs" aria-label="Sync local CLIs" className={iconBtn} onClick={() => refreshProviders()}>
          <Ms name="sync" className={`text-[16px] ${providersLoading ? "animate-spin" : ""}`} />
        </button>
        <button type="button" title="Session history" aria-label="Session history" className={iconBtn} onClick={() => setView("history")}>
          <Ms name="history" className="text-[16px]" />
        </button>
        <button type="button" title="Projects" aria-label="Projects" className={iconBtn} onClick={() => setView("projects")}>
          <Ms name="folder" className="text-[16px]" />
        </button>
        <button type="button" title="Providers" aria-label="Providers" className={iconBtn} onClick={() => setView("providers")}>
          <Ms name="hub" className="text-[16px]" />
        </button>
        <button
          type="button"
          title="Shell"
          aria-label="Shell"
          onClick={() => toggleTerminal()}
          className={`${smallBtn} ${view === "shell" ? "text-light-on-surface bg-light-surface-container-low" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"}`}
        >
          <Ms name="terminal" className="text-[15px]" />
        </button>
        <div className="w-px h-4 bg-light-outline-variant mx-gutter-xs" aria-hidden="true" />
        <button
          type="button"
          title={theme === "dark" ? "Switch to light mode (⌘⇧L)" : "Switch to dark mode (⌘⇧L)"}
          aria-label="Toggle dark mode"
          aria-pressed={theme === "dark"}
          onClick={() => toggleTheme()}
          className={iconBtn}
        >
          <Ms name={theme === "dark" ? "light_mode" : "dark_mode"} className="text-[16px]" />
        </button>
        <button
          type="button"
          title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar (⌘B)`}
          aria-label="Toggle sidebar"
          aria-pressed={!sidebarCollapsed}
          onClick={() => toggleSidebar()}
          className={`${smallBtn} ${!sidebarCollapsed ? "text-light-on-surface bg-light-surface-container-low" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"}`}
        >
          <Ms name="dock_to_left" className="text-[15px]" />
        </button>
        <button
          type="button"
          title="Toggle inspector"
          aria-label="Toggle inspector"
          aria-pressed={rightPanelOpen}
          onClick={() => toggleRightPanel()}
          className={`${smallBtn} ${rightPanelOpen ? "text-light-on-surface bg-light-surface-container-low" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"}`}
        >
          <Ms name="dock_to_right" className="text-[15px]" />
        </button>
        <button
          type="button"
          title="Add custom CLI"
          aria-label="Add custom CLI"
          onClick={() => setAddCliOpen(true)}
          className={`${smallBtn} bg-light-surface-container text-light-on-surface hover:bg-light-surface-container-high`}
        >
          <Ms name="add" className="text-[15px]" />
        </button>
      </div>
    </header>
  );
}
