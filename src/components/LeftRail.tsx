"use client";

import { useMemo, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { basename, relativeTime, shortPath } from "@/lib/format";
import type { ProviderId } from "@/shared/types";

export function LeftRail() {
  const view = useApp((s) => s.view);
  const providers = useApp((s) => s.providers);
  const activeProvider = useApp((s) => s.activeProvider);
  const conversations = useApp((s) => s.conversations);
  const loadingHistory = useApp((s) => s.loadingHistory);
  const running = useApp((s) => s.running);
  const activeConversationId = useApp((s) => s.activeConversationId);
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const terminalOpen = useApp((s) => s.terminalOpen);
  const setView = useApp((s) => s.setView);
  const setActiveProvider = useApp((s) => s.setActiveProvider);
  const newConversation = useApp((s) => s.newConversation);
  const openConversation = useApp((s) => s.openConversation);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const loadHistory = useApp((s) => s.loadHistory);
  const provider = useActiveProvider();
  const [filter, setFilter] = useState("");

  const sessions = conversations[activeProvider] ?? [];
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((c) => `${c.title} ${c.projectPath ?? ""} ${c.preview ?? ""} ${c.model ?? ""}`.toLowerCase().includes(q));
  }, [sessions, filter]);

  const loading = Boolean(loadingHistory[activeProvider]);

  const selectProvider = (id: ProviderId) => {
    setView("workspace");
    setActiveProvider(id);
  };

  const lastChecked = useMemo(() => {
    const times = providers.map((p) => (p.lastChecked ? Date.parse(p.lastChecked) : 0)).filter(Boolean);
    return times.length ? Math.max(...times) : 0;
  }, [providers]);

  const historyPath = provider?.historyLocation ? shortPath(provider.historyLocation).replace(/^~?\//, "~/") : provider ? shortPath(provider.configPath ?? "") : "";

  if (collapsed) {
    return (
      <aside className="w-[62px] shrink-0 flex flex-col items-center bg-light-surface-container-low border-r border-light-outline-variant py-2 gap-1 overflow-y-auto">
        <button
          type="button"
          onClick={toggleSidebar}
          className="w-9 h-9 rounded inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container"
          title="Expand sidebar"
        >
          <Ms name="menu_open" className="text-[18px]" />
        </button>
        <div className="w-8 h-px bg-light-outline-variant my-1" />
        {providers.map((p) => {
          const active = p.id === activeProvider && view === "workspace";
          const isRunning = running.some((r) => r.providerId === p.id);
          return (
            <button
              key={p.id}
              type="button"
              title={`${p.name} — ${p.installed ? p.version ?? "installed" : "not installed"}`}
              onClick={() => selectProvider(p.id)}
              className={`relative w-9 h-9 rounded inline-flex items-center justify-center transition-colors ${
                active
                  ? "bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant"
                  : "text-light-on-surface-variant hover:bg-light-surface-container border border-transparent"
              }`}
            >
              <ProviderLogo id={p.id} name={p.name} className="w-[18px] h-[18px]" />
              {isRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-light-secondary animate-pulse" />}
              {!p.installed && <span className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-light-outline-variant" />}
            </button>
          );
        })}
        <div className="w-8 h-px bg-light-outline-variant my-1" />
        {[
          { icon: "history", label: "History", active: view === "history", onClick: () => setView("history") },
          { icon: "folder_copy", label: "Projects", active: view === "projects", onClick: () => setView("projects") },
          { icon: "hub", label: "Providers", active: view === "providers", onClick: () => setView("providers") },
          { icon: "terminal", label: "Terminal", active: terminalOpen, onClick: () => toggleTerminal() },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.label}
            onClick={item.onClick}
            className={`w-9 h-9 rounded inline-flex items-center justify-center ${
              item.active ? "bg-light-secondary-container text-light-on-secondary-container" : "text-light-on-surface-variant hover:bg-light-surface-container"
            }`}
          >
            <Ms name={item.icon} className="text-[18px]" />
          </button>
        ))}
      </aside>
    );
  }

  return (
    <aside className="w-[276px] shrink-0 flex flex-col bg-light-surface-container-low border-r border-light-outline-variant min-h-0">
      {/* Provider icon tabs */}
      <div className="p-3 border-b border-light-outline-variant flex flex-col gap-2">
        <div className="flex items-start justify-between gap-1">
          <div id="provider-tablist" role="tablist" aria-label="Agent CLI Providers" className="flex items-center gap-1 flex-wrap min-w-0">
            {providers.map((p) => {
              const active = p.id === activeProvider && view === "workspace";
              const isRunning = running.some((r) => r.providerId === p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={p.name}
                  title={`${p.name} (${p.executable || "cli"}${p.version ? ` · v${p.version}` : ""})${p.installed ? "" : " — not installed"}`}
                  onClick={() => selectProvider(p.id)}
                  className={`relative inline-flex items-center justify-center w-9 h-9 rounded transition-colors duration-state-change ease-state-change ${
                    active
                      ? "bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant shadow-sm"
                      : "text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface border border-transparent"
                  }`}
                >
                  <ProviderLogo id={p.id} name={p.name} className="w-[18px] h-[18px]" />
                  {isRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-light-secondary animate-pulse" aria-hidden="true" />}
                  {!p.installed && !isRunning && <span className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-light-outline-variant" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-1">{providers.length} CLIs</span>
        </div>
        <div className="flex items-center justify-between gap-1">
          <span className="font-label text-label-sm text-light-on-surface truncate">{provider?.name ?? "Provider"}</span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant truncate max-w-[140px]">
            {provider ? `${provider.executable || provider.id}${provider.version ? ` · v${provider.version}` : provider.installed ? "" : " · not found"}` : ""}
          </span>
        </div>
      </div>

      {/* Secondary navigation */}
      <div className="px-3 pt-3">
        <div className="grid grid-cols-5 gap-1 p-1 rounded-md bg-light-surface-container-lowest border border-light-outline-variant">
          {[
            { key: "workspace", icon: "forum", label: "Chat", active: view === "workspace", onClick: () => setView("workspace") },
            { key: "history", icon: "history", label: "History", active: view === "history", onClick: () => setView("history") },
            { key: "projects", icon: "folder_copy", label: "Projects", active: view === "projects", onClick: () => setView("projects") },
            { key: "providers", icon: "hub", label: "Providers", active: view === "providers", onClick: () => setView("providers") },
            { key: "terminal", icon: "terminal", label: "Shell", active: terminalOpen, onClick: () => toggleTerminal() },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              title={item.label}
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded transition-colors ${
                item.active ? "bg-light-secondary-container text-light-on-secondary-container" : "text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface"
              }`}
            >
              <Ms name={item.icon} className="text-[16px]" />
              <span className="font-label text-[10px] leading-3">{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Session history */}
      <div className="flex-1 flex flex-col p-3 gap-3 min-h-0">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-[0.04em] truncate">{provider?.name ?? "Provider"} History</span>
          <button
            type="button"
            onClick={() => {
              setView("workspace");
              newConversation();
            }}
            className="inline-flex items-center gap-1 text-light-primary hover:underline shrink-0"
            title="New session (⌘N)"
          >
            <Ms name="edit_square" className="text-[15px]" />
            <span className="font-label text-label-sm">New session</span>
          </button>
        </div>

        <label className="block">
          <span className="sr-only">Filter session history</span>
          <div className="relative flex items-center">
            <Ms name="search" className="text-[15px] text-light-on-surface-variant absolute left-2 pointer-events-none" />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter sessions or projects..."
              className="w-full pl-8 pr-2 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
            />
          </div>
        </label>

        <div id="session-history-list" className="flex flex-col gap-1 overflow-y-auto min-h-0 pr-0.5 flex-1">
          {loading && sessions.length === 0 && (
            <div className="flex items-center gap-2 py-4 text-light-on-surface-variant font-body text-body-sm">
              <Ms name="progress_activity" className="text-[16px] animate-spin" />
              Loading history…
            </div>
          )}
          {!loading && filtered.length === 0 && (
            <p className="font-body text-body-sm text-light-on-surface-variant py-3">
              {sessions.length === 0 ? (provider?.capabilities.history ? "No sessions discovered yet." : `${provider?.name ?? "This provider"} does not expose a history interface.`) : "No matching sessions."}
            </p>
          )}
          {filtered.map((s) => {
            const isActive = view === "workspace" && activeConversationId === s.id;
            const isRunningHere = running.some((r) => r.conversationId === s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setView("workspace");
                  openConversation(s);
                }}
                className={`w-full flex flex-col gap-1 p-2 rounded text-left transition-colors duration-state-change ease-state-change ${
                  isActive ? "bg-light-surface-container-lowest border border-light-outline-variant shadow-sm" : "hover:bg-light-surface-container border border-transparent"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="font-label text-label-lg text-light-on-surface line-clamp-2 leading-[18px]">{s.title || "Untitled conversation"}</span>
                  {s.favorite && <Ms name="keep" filled className="text-[14px] text-warning shrink-0" title="Pinned" />}
                  {isRunningHere && <Ms name="progress_activity" className="text-[14px] text-light-primary animate-spin shrink-0" />}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                    {s.source === "local" ? "live session" : s.projectPath ? basename(s.projectPath) : s.model || "imported"}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0">{relativeTime(s.updatedAt)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-3 py-2 border-t border-light-outline-variant flex items-center justify-between bg-light-surface-container gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <Ms name="history" className="text-[15px] text-light-secondary" />
          <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums truncate">
            {lastChecked ? `Synced ${relativeTime(lastChecked).replace(" ago", " ago")}` : "Not synced yet"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => provider && loadHistory(activeProvider, true)}
          className="font-mono text-mono-sm text-light-on-surface-variant hover:text-light-on-surface truncate max-w-[110px]"
          title={`${historyPath || "history"} — click to refresh`}
        >
          {historyPath || "~/.relay"}
        </button>
      </div>
    </aside>
  );
}
