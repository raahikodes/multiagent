"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { TitleBar } from "./TitleBar";
import { LeftRail } from "./LeftRail";
import { Workspace } from "./Workspace";
import { InspectorPanel } from "./InspectorPanel";
import { HistoryView } from "./HistoryView";
import { ProjectsView } from "./ProjectsView";
import { ProvidersView } from "./ProvidersView";
import { ShellView } from "./ShellView";
import { CommandPalette } from "./CommandPalette";
import { CompareModal } from "./CompareModal";
import { HandoffModal } from "./HandoffModal";
import { AddCliModal } from "./AddCliModal";
import { Toasts } from "./Toasts";
import { bridge, hasBridge } from "@/lib/bridge";
import { Ms } from "./ProviderLogo";

export default function AppShell() {
  const ready = useApp((s) => s.ready);
  const view = useApp((s) => s.view);
  const rightPanelOpen = useApp((s) => s.rightPanelOpen);
  const compareOpen = useApp((s) => s.compare.open);
  const handoffOpen = useApp((s) => s.handoff.open);
  const addCliOpen = useApp((s) => s.addCliOpen);
  const paletteOpen = useApp((s) => s.paletteOpen);

  const activeDirectory = useApp((s) => s.projects.find((p) => p.id === s.activeProjectId)?.directory ?? "");

  useEffect(() => {
    useApp.getState().init();
  }, []);

  // Single repository watcher for the active project (main process owns fs.watch; renderer subscribes to events).
  useEffect(() => {
    if (!activeDirectory || !hasBridge()) return;
    bridge().git.watch(activeDirectory).catch(() => {});
    return () => {
      bridge().git.unwatch().catch(() => {});
    };
  }, [activeDirectory]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const state = useApp.getState();
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      if (e.key === "Escape") {
        if (state.paletteOpen) {
          state.setPaletteOpen(false);
          e.preventDefault();
        } else if (state.compare.open) {
          state.closeCompare();
          e.preventDefault();
        } else if (state.handoff.open) {
          state.closeHandoff();
          e.preventDefault();
        } else if (state.addCliOpen) {
          state.setAddCliOpen(false);
          e.preventDefault();
        } else if (state.running.length > 0 && !typing) {
          state.stopActiveRun();
          e.preventDefault();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        state.setPaletteOpen(true);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        state.toggleTheme();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        state.setView("history");
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        state.setView("projects");
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        state.setView("providers");
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        state.toggleRightPanel();
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "b" && !typing) {
        e.preventDefault();
        state.toggleSidebar();
        return;
      }
      if (mod && (e.key === "`" || (e.shiftKey && e.key === "~"))) {
        e.preventDefault();
        state.toggleTerminal();
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        state.setView("workspace");
        state.newConversation();
        return;
      }
      if (mod && !e.shiftKey && /^[1-8]$/.test(e.key) && !typing) {
        const list = state.providers;
        const targetProvider = list[Number(e.key) - 1];
        if (targetProvider) {
          e.preventDefault();
          state.setView("workspace");
          state.setActiveProvider(targetProvider.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!hasBridge()) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-light-surface p-10">
        <div className="max-w-md text-center">
          <div className="w-12 h-12 rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center mb-4">
            <Ms name="terminal" className="text-[24px]" />
          </div>
          <h1 className="font-headline text-headline-lg text-light-on-surface mb-2">MultiAgent Desktop</h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            This interface runs inside the Electron desktop shell. Start the app with <code>npm run dev</code> or <code>npm start</code> to connect to your local agent CLIs.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-light-background text-light-on-surface font-body overflow-hidden">
      <TitleBar />
      <div className="flex-1 flex min-h-0">
        <LeftRail />
        <div className="flex-1 flex min-w-0 min-h-0">
          <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-light-background">
            {!ready ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
                <Ms name="progress_activity" className="text-[20px] text-light-primary animate-spin" />
                Starting MultiAgent workspace…
              </div>
            ) : (
              <div className="flex-1 flex min-h-0 min-w-0">
                {view !== "shell" && (
                  <>
                    {view === "workspace" && <Workspace />}
                    {view === "history" && <HistoryView />}
                    {view === "projects" && <ProjectsView />}
                    {view === "providers" && <ProvidersView />}
                  </>
                )}
                <div style={{ display: view === "shell" ? "flex" : "none" }} className="flex-1 min-w-0 min-h-0">
                  <ShellView active={view === "shell"} />
                </div>
              </div>
            )}
          </main>
          {ready && rightPanelOpen && <InspectorPanel />}
        </div>
      </div>
      <CommandPalette />
      {compareOpen && <CompareModal />}
      {handoffOpen && <HandoffModal />}
      {addCliOpen && <AddCliModal />}
      <Toasts />
    </div>
  );
}
