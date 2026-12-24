"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { Workspace } from "./Workspace";
import { ContextPanel } from "./ContextPanel";
import { HistoryView } from "./HistoryView";
import { ProjectsView } from "./ProjectsView";
import { ProvidersView } from "./ProvidersView";
import { TerminalPanel } from "./TerminalPanel";
import { CommandPalette } from "./CommandPalette";
import { CompareModal } from "./CompareModal";
import { HandoffModal } from "./HandoffModal";
import { Toasts } from "./Toasts";
import type { ProviderId } from "@/shared/types";
import { hasBridge } from "@/lib/bridge";

const PROVIDER_ORDER: ProviderId[] = ["opencode", "codex", "antigravity", "claude", "gemini", "aider", "cursor", "custom"];

export default function AppShell() {
  const ready = useApp((s) => s.ready);
  const view = useApp((s) => s.view);
  const rightPanelOpen = useApp((s) => s.rightPanelOpen);
  const compareOpen = useApp((s) => s.compare.open);
  const handoffOpen = useApp((s) => s.handoff.open);
  const paletteOpen = useApp((s) => s.paletteOpen);

  useEffect(() => {
    useApp.getState().init();
  }, []);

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
        } else if (state.running.length > 0) {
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
        e.preventDefault();
        const id = PROVIDER_ORDER[Number(e.key) - 1];
        if (state.providers.some((p) => p.id === id)) {
          state.setView("workspace");
          state.setActiveProvider(id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!hasBridge()) {
    return (
      <div className="app-root" style={{ alignItems: "center", justifyContent: "center", padding: 40 }}>
        <div style={{ maxWidth: 520, textAlign: "center" }}>
          <div className="brand-mark" style={{ width: 46, height: 46, margin: "0 auto 16px", fontSize: 18 }}>MA</div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>MultiAgent Desktop</h1>
          <p className="muted" style={{ lineHeight: 1.6 }}>
            This interface runs inside the Electron desktop shell. Start the app with <code>npm run dev</code> or <code>npm start</code> to connect to your local agent CLIs.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-root">
      <div className="app-body">
        <Sidebar />
        <div className="main">
          <TopBar />
          {!ready ? (
            <div className="flex" style={{ flex: 1, justifyContent: "center", color: "var(--text-2)" }}>
              <span className="spinner" /> Starting MultiAgent workspace…
            </div>
          ) : (
            <div className="content-area">
              {view === "workspace" && (
                <>
                  <Workspace />
                  {rightPanelOpen && <ContextPanel />}
                </>
              )}
              {view === "history" && <HistoryView />}
              {view === "projects" && <ProjectsView />}
              {view === "providers" && <ProvidersView />}
            </div>
          )}
          <TerminalPanel />
        </div>
      </div>
      <CommandPalette />
      {compareOpen && <CompareModal />}
      {handoffOpen && <HandoffModal />}
      <Toasts />
    </div>
  );
}
