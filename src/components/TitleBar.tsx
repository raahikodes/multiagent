"use client";

import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";

export function TitleBar() {
  const platform = useApp((s) => s.platform);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const providers = useApp((s) => s.providers);
  const providersLoading = useApp((s) => s.providersLoading);
  const setView = useApp((s) => s.setView);
  const setPaletteOpen = useApp((s) => s.setPaletteOpen);
  const refreshProviders = useApp((s) => s.refreshProviders);
  const setAddCliOpen = useApp((s) => s.setAddCliOpen);
  const toggleRightPanel = useApp((s) => s.toggleRightPanel);
  const rightPanelOpen = useApp((s) => s.rightPanelOpen);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const terminalOpen = useApp((s) => s.terminalOpen);

  const project = projects.find((p) => p.id === activeProjectId);
  const installed = providers.filter((p) => p.installed).length;

  return (
    <header
      className={`flex items-center justify-between gap-gutter-lg px-gutter-lg py-gutter-sm bg-white/70 backdrop-blur-xl border-b border-light-outline-variant titlebar-drag shrink-0 ${
        platform === "darwin" ? "pl-[84px]" : ""
      }`}
      style={{ height: 50 }}
    >
      <div className="flex items-center gap-gutter-md min-w-0 titlebar-no-drag">
        <button type="button" className="flex items-center gap-gutter-sm shrink-0" onClick={() => setView("workspace")} title="MultiAgent home">
          <span
            className="w-7 h-7 rounded-lg text-white inline-flex items-center justify-center text-[11px] font-extrabold tracking-tight shrink-0"
            style={{
              background: "linear-gradient(135deg, #8b6cff 0%, #5b8cff 55%, #22d3ee 100%)",
              boxShadow: "0 4px 14px rgba(124,92,255,0.35), inset 0 1px 0 rgba(255,255,255,0.35)",
            }}
          >
            MA
          </span>
          <span className="flex flex-col items-start leading-none">
            <span className="font-title text-title-md text-light-on-surface" style={{ letterSpacing: "-0.2px" }}>
              MultiAgent
            </span>
            <span className="hidden xl:inline font-label text-[8px] uppercase tracking-[0.14em] text-light-on-surface-variant mt-0.5">Unified AI Workspace</span>
          </span>
        </button>

        <span className="text-light-outline-variant select-none">/</span>

        <button
          type="button"
          onClick={() => setView("projects")}
          className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded bg-white/80 border border-light-outline-variant hover:border-light-primary/40 transition-colors min-w-0 shadow-[0_1px_2px_rgba(30,22,85,0.04)]"
          title={project ? `${project.directory} — click to manage projects` : "Select or add a project"}
        >
          <Ms name="folder_open" className="text-[15px] text-light-outline" />
          <span className="font-mono text-mono-sm text-light-on-surface truncate max-w-[180px]">{project ? project.name : "Select project"}</span>
          {project?.vcs?.branch && (
            <>
              <span className="text-light-outline-variant">·</span>
              <Ms name="account_tree" className="text-[15px] text-light-secondary" />
              <span className="font-mono text-mono-sm text-light-secondary truncate max-w-[150px]">{project.vcs.branch}</span>
            </>
          )}
        </button>

        <span className="hidden lg:inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-success-container text-on-success-container shrink-0">
          <Ms name="computer" className="text-[13px]" />
          <span className="font-label text-label-sm">Local $PATH · {installed} CLI{installed === 1 ? "" : "s"} ready</span>
        </span>
      </div>

      <div className="flex items-center gap-gutter-xs shrink-0 titlebar-no-drag">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="inline-flex items-center gap-gutter-sm h-8 px-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          title="Global search & command palette (⌘K)"
        >
          <Ms name="search" className="text-[17px]" />
          <span className="font-label text-label-sm hidden md:inline">Search</span>
          <span className="hidden md:inline font-mono text-[10.5px] text-light-outline border border-light-outline-variant rounded px-1 leading-4">⌘K</span>
        </button>

        <button
          type="button"
          id="btn-sync-clis"
          onClick={() => refreshProviders()}
          className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          title="Sync installed CLIs & refresh history"
        >
          <Ms name="sync" className={`text-[17px] text-light-secondary ${providersLoading ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={() => useApp.getState().setView("history")}
          className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          title="Unified history across every provider (⌘⇧H)"
        >
          <Ms name="history" className="text-[17px]" />
        </button>

        <button
          type="button"
          onClick={() => useApp.getState().setView("projects")}
          className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          title="Projects (⌘⇧P)"
        >
          <Ms name="folder_copy" className="text-[17px]" />
        </button>

        <button
          type="button"
          onClick={() => useApp.getState().setView("providers")}
          className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          title="Provider dashboard (⌘⇧A)"
        >
          <Ms name="hub" className="text-[17px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleTerminal()}
          className={`inline-flex items-center justify-center w-8 h-8 rounded border transition-colors ${
            terminalOpen
              ? "border-light-primary bg-light-primary text-light-on-primary"
              : "border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
          }`}
          title="Toggle terminal (⌘`)"
        >
          <Ms name="terminal" className="text-[17px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel()}
          className={`inline-flex items-center justify-center w-8 h-8 rounded border transition-colors ${
            rightPanelOpen
              ? "border-light-primary bg-light-primary text-light-on-primary"
              : "border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
          }`}
          title="Toggle context panel (⌘⇧B)"
        >
          <Ms name="right_panel_close" className="text-[17px]" />
        </button>

        <button
          type="button"
          id="btn-open-add-cli"
          onClick={() => setAddCliOpen(true)}
          className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors"
          title="Add CLI provider"
        >
          <Ms name="add" className="text-[18px]" />
        </button>
      </div>
    </header>
  );
}
