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
  const iconBtn =
    "inline-flex items-center justify-center w-7 h-7 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors";

  return (
    <header
      className={`h-10 flex items-center justify-between gap-3 px-3 bg-white/75 backdrop-blur-xl border-b border-light-outline-variant titlebar-drag shrink-0 ${
        platform === "darwin" ? "pl-[84px]" : ""
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 titlebar-no-drag">
        <button type="button" className="flex items-center gap-1.5 shrink-0" onClick={() => setView("workspace")} title="MultiAgent home">
          <span
            className="w-6 h-6 rounded-md text-white inline-flex items-center justify-center text-[9.5px] font-extrabold tracking-tight shrink-0"
            style={{
              background: "linear-gradient(135deg, #8b6cff 0%, #5b8cff 55%, #22d3ee 100%)",
              boxShadow: "0 3px 10px rgba(124,92,255,0.3), inset 0 1px 0 rgba(255,255,255,0.35)",
            }}
          >
            MA
          </span>
          <span className="font-label text-label-lg text-light-on-surface font-semibold">MultiAgent</span>
        </button>

        <span className="text-light-outline-variant select-none" aria-hidden="true">
          /
        </span>

        <button
          type="button"
          onClick={() => setView("projects")}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors min-w-0"
          title={project ? `${project.directory} — click to manage projects` : "Select or add a project"}
        >
          <Ms name="folder_open" className="text-[15px] text-light-outline" />
          <span className="font-label text-label-sm text-light-on-surface truncate max-w-[170px]">{project ? project.name : "Select project"}</span>
          {project?.vcs?.branch && (
            <>
              <span className="text-light-outline-variant">·</span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant truncate max-w-[130px]">{project.vcs.branch}</span>
            </>
          )}
        </button>

        <span className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-success-container text-on-success-container shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
          <span className="font-label text-label-sm">{installed} CLI{installed === 1 ? "" : "s"} ready</span>
        </span>
      </div>

      <div className="flex items-center gap-0.5 shrink-0 titlebar-no-drag">
        <button type="button" onClick={() => setPaletteOpen(true)} className={iconBtn} title="Global search & command palette (⌘K)">
          <Ms name="search" className="text-[17px]" />
        </button>

        <button type="button" id="btn-sync-clis" onClick={() => refreshProviders()} className={iconBtn} title="Sync installed CLIs & refresh history">
          <Ms name="sync" className={`text-[16px] ${providersLoading ? "animate-spin" : ""}`} />
        </button>

        <button type="button" onClick={() => setView("history")} className={iconBtn} title="Unified history (⌘⇧H)">
          <Ms name="history" className="text-[17px]" />
        </button>

        <button type="button" onClick={() => setView("projects")} className={iconBtn} title="Projects (⌘⇧P)">
          <Ms name="folder_copy" className="text-[17px]" />
        </button>

        <button type="button" onClick={() => setView("providers")} className={iconBtn} title="Provider dashboard (⌘⇧A)">
          <Ms name="hub" className="text-[17px]" />
        </button>

        <span className="w-px h-4 bg-light-outline-variant mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => toggleTerminal()}
          className={`${iconBtn} ${terminalOpen ? "bg-light-surface-container text-light-primary" : ""}`}
          title="Toggle terminal (⌘`)"
        >
          <Ms name="terminal" className="text-[17px]" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel()}
          className={`${iconBtn} ${rightPanelOpen ? "bg-light-surface-container text-light-primary" : ""}`}
          title="Toggle context panel (⌘⇧B)"
        >
          <Ms name="right_panel_close" className="text-[17px]" />
        </button>

        <button
          type="button"
          id="btn-open-add-cli"
          onClick={() => setAddCliOpen(true)}
          className="ml-0.5 inline-flex items-center justify-center w-7 h-7 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors"
          title="Add CLI provider"
        >
          <Ms name="add" className="text-[17px]" />
        </button>
      </div>
    </header>
  );
}
