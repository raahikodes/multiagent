"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { basename, relativeTime, shortPath } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Conversation, ProviderId } from "@/shared/types";

/**
 * Resolve the real project a conversation belongs to — mirrors how each provider groups its own
 * chats: registered workspace name if it is one of our projects, otherwise the provider project
 * folder (OpenCode project worktree, Codex cwd, Antigravity workspace folder, Claude cwd, …).
 */
interface ProjectGroup {
  key: string;
  name: string;
  items: Conversation[];
}

type SidebarContextMenu =
  | { x: number; y: number; kind: "project"; key: string; name: string; items: Conversation[] }
  | { x: number; y: number; kind: "chat"; conv: Conversation };

interface RenameDialogState {
  kind: "project" | "chat";
  key?: string;
  conv?: Conversation;
  current: string;
  value: string;
  error?: string;
}

function projectGroupFor(
  projectPath: string | null,
  projects: { name: string; directory: string }[],
  home: string,
  aliases: Record<string, string> = {},
): { key: string; name: string } {
  const named = (key: string, fallback: string) => ({ key, name: (aliases[key] ?? "").trim() || fallback });
  if (!projectPath) return named("__none__", "No project");
  const clean = projectPath.replace(/\/+$/, "");
  const proj = projects.find((p) => p.directory === clean);
  if (proj) return { key: clean, name: proj.name };
  // Multica agent workspaces (task chats and issue runs) all live under a workspace folder; group them together.
  if (/\/multica_workspaces[^/]*\/[^/]+\/(?:task-|rks-)[^/]+/.test(clean)) return named("__multica__", "Multica");
  if (clean === home.replace(/\/+$/, "")) return named(clean, "Home");
  const parts = clean.split("/").filter(Boolean);
  const base = parts[parts.length - 1] || clean;
  // Generic task workdirs (outside Multica) share the folder name "workdir"; identify them by their task folder.
  if (base === "workdir" && parts.length >= 2) return named(clean, parts[parts.length - 2]);
  if (base === "workdir") return named(clean, "workdir");
  return named(clean, base || clean);
}

export function LeftRail() {
  const activeView = useApp((s) => s.view);
  const view = useApp((s) => s.rail);
  const providers = useApp((s) => s.providers);
  const projects = useApp((s) => s.projects);
  const home = useApp((s) => s.home);
  const activeProvider = useApp((s) => s.activeProvider);
  const conversations = useApp((s) => s.conversations);
  const loadingHistory = useApp((s) => s.loadingHistory);
  const running = useApp((s) => s.running);
  const activeConversationId = useApp((s) => s.activeConversationId);
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const sidebarWidth = useApp((s) => s.sidebarWidth);
  const setSidebarWidth = useApp((s) => s.setSidebarWidth);
  const terminalTabs = useApp((s) => s.terminalTabs);
  const activeTerminalId = useApp((s) => s.activeTerminalId);
  const shellInfo = useApp((s) => s.shellInfo);
  const setView = useApp((s) => s.setView);
  const setActiveProvider = useApp((s) => s.setActiveProvider);
  const newConversation = useApp((s) => s.newConversation);
  const openConversation = useApp((s) => s.openConversation);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const loadHistory = useApp((s) => s.loadHistory);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const setActiveTerminal = useApp((s) => s.setActiveTerminal);
  const projectAliases = useApp((s) => s.prefs.projectAliases ?? {});
  const renameConversation = useApp((s) => s.renameConversation);
  const deleteConversations = useApp((s) => s.deleteConversations);
  const setProjectAlias = useApp((s) => s.setProjectAlias);
  const saveProject = useApp((s) => s.saveProject);
  const removeProject = useApp((s) => s.removeProject);
  const pushToast = useApp((s) => s.pushToast);
  const provider = useActiveProvider();
  const [filter, setFilter] = useState("");
  const [allChats, setAllChats] = useState<Conversation[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [groupsHydrated, setGroupsHydrated] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<SidebarContextMenu | null>(null);
  const [renameDialog, setRenameDialog] = useState<RenameDialogState | null>(null);
  const widthRef = useRef(sidebarWidth);
  widthRef.current = sidebarWidth;

  // Restore collapsed project groups (local UI preference, not synced to workspace store).
  useEffect(() => {
    try {
      const raw = localStorage.getItem("ma-collapsed-project-groups");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCollapsedGroups(new Set(parsed.filter((k) => typeof k === "string")));
      }
    } catch {
      /* ignore corrupt prefs */
    }
    setGroupsHydrated(true);
  }, []);

  useEffect(() => {
    if (!groupsHydrated) return;
    try {
      localStorage.setItem("ma-collapsed-project-groups", JSON.stringify([...collapsedGroups]));
    } catch {
      /* ignore storage errors */
    }
  }, [collapsedGroups, groupsHydrated]);

  const startResize = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = widthRef.current;
    let latest = startWidth;
    setResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onMove = (ev: MouseEvent) => {
      latest = startWidth + (ev.clientX - startX);
      setSidebarWidth(latest, false);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setResizing(false);
      setSidebarWidth(latest, true);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const chatCount = Object.values(conversations).reduce((n, l) => n + (l?.length ?? 0), 0);

  const loadAllChats = useCallback(async () => {
    if (!hasBridge()) return;
    try {
      const all: Conversation[] = await bridge().history.all();
      setAllChats(all ?? []);
    } catch {
      /* keep the previous list on transient errors */
    }
  }, []);

  // Load every provider's conversations for the "All chats", project-grouped and History rails.
  useEffect(() => {
    if (!hasBridge() || view === "shell") return;
    let alive = true;
    bridge()
      .history.all()
      .then((all: Conversation[]) => {
        if (alive) setAllChats(all ?? []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, activeConversationId, running.length, chatCount]);

  // Close the context menu on outside click / scroll / Escape.
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  const sessions = conversations[activeProvider] ?? [];
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((c) => `${c.title} ${c.projectPath ?? ""} ${c.preview ?? ""} ${c.model ?? ""}`.toLowerCase().includes(q));
  }, [sessions, filter]);

  const sortedChats = useMemo(() => [...allChats].sort((a, b) => b.updatedAt - a.updatedAt), [allChats]);

  // Projects are scoped to the active agent: each provider has its own project list.
  const providerChats = useMemo(() => sortedChats.filter((c) => c.providerId === activeProvider), [sortedChats, activeProvider]);

  const projectChats = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return providerChats;
    return providerChats.filter((c) => {
      const g = projectGroupFor(c.projectPath, projects, home, projectAliases);
      return `${c.title} ${c.preview ?? ""} ${c.projectPath ?? ""} ${g.name}`.toLowerCase().includes(q);
    });
  }, [providerChats, filter, projects, home, projectAliases]);

  const chatsByProject = useMemo(() => {
    const map = new Map<string, ProjectGroup>();
    for (const c of projectChats) {
      const g = projectGroupFor(c.projectPath, projects, home, projectAliases);
      const entry = map.get(g.key) ?? { key: g.key, name: g.name, items: [] };
      entry.items.push(c);
      map.set(g.key, entry);
    }
    return [...map.values()];
  }, [projectChats, projects, home, projectAliases]);

  const toggleProjectGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const anyGroupExpanded = chatsByProject.some((g) => !collapsedGroups.has(g.key));
  const toggleAllGroups = () => {
    if (anyGroupExpanded) setCollapsedGroups(new Set(chatsByProject.map((g) => g.key)));
    else setCollapsedGroups(new Set());
  };

  const loading = Boolean(loadingHistory[activeProvider]);

  const selectProvider = (id: ProviderId) => {
    if (view === "shell") setView("workspace");
    setActiveProvider(id);
  };

  const lastChecked = useMemo(() => {
    const times = providers.map((p) => (p.lastChecked ? Date.parse(p.lastChecked) : 0)).filter(Boolean);
    return times.length ? Math.max(...times) : 0;
  }, [providers]);

  const historyPath = provider?.historyLocation ? shortPath(provider.historyLocation).replace(/^~?\//, "~/") : provider ? shortPath(provider.configPath ?? "") : "";
  const runningShells = terminalTabs.filter((t) => t.kind === "shell" && !t.exited).length;
  /* ------------------------- rename / delete actions ------------------------ */
  const openProjectMenu = (e: React.MouseEvent, group: ProjectGroup) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, kind: "project", key: group.key, name: group.name, items: group.items });
  };

  const openChatMenu = (e: React.MouseEvent, conv: Conversation) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, kind: "chat", conv });
  };

  const beginRename = (target: RenameDialogState) => {
    setCtxMenu(null);
    setRenameDialog({ ...target, value: target.current });
  };

  const submitRename = async () => {
    if (!renameDialog) return;
    const value = renameDialog.value.replace(/\s+/g, " ").trim();
    if (!value) {
      setRenameDialog({ ...renameDialog, error: renameDialog.kind === "project" ? "Project name cannot be empty." : "Chat title cannot be empty." });
      return;
    }
    if (value === renameDialog.current) {
      setRenameDialog(null);
      return;
    }
    if (renameDialog.kind === "project" && renameDialog.key) {
      const proj = projects.find((p) => p.directory === renameDialog.key);
      if (proj) {
        const saved = await saveProject({ id: proj.id, name: value, directory: proj.directory, preferredProvider: proj.preferredProvider, instructions: proj.instructions });
        if (!saved) {
          setRenameDialog({ ...renameDialog, error: "Could not rename this project." });
          return;
        }
      } else {
        const ok = await setProjectAlias(renameDialog.key, value);
        if (!ok) {
          setRenameDialog({ ...renameDialog, error: "Could not rename this project." });
          return;
        }
        pushToast(`Project renamed to "${value}"`, "success");
      }
      setRenameDialog(null);
      return;
    }
    if (renameDialog.kind === "chat" && renameDialog.conv) {
      const ok = await renameConversation(renameDialog.conv, value);
      if (!ok) {
        setRenameDialog({ ...renameDialog, error: "Could not rename this chat." });
        return;
      }
      pushToast("Chat renamed", "success");
      await loadAllChats();
      setRenameDialog(null);
    }
  };

  const handleDeleteChat = async (conv: Conversation) => {
    setCtxMenu(null);
    const title = conv.title || "Untitled conversation";
    const isLocal = conv.source === "local" || conv.id.startsWith("local:");
    const ok = window.confirm(
      `Delete chat "${title}"?\n\n${
        isLocal ? "This permanently deletes the local conversation." : "It will be hidden in MultiAgent. Your original history in the provider CLI is not modified."
      }`,
    );
    if (!ok) return;
    const removed = await deleteConversations([conv]);
    if (removed > 0) {
      pushToast("Chat deleted", "info");
      await loadAllChats();
    } else {
      pushToast("Could not delete chat", "error");
    }
  };

  const handleDeleteProject = async (group: ProjectGroup) => {
    setCtxMenu(null);
    // Delete the whole project group, even when a search filter is active.
    const allItems = sortedChats.filter((c) => c.providerId === activeProvider && projectGroupFor(c.projectPath, projects, home, projectAliases).key === group.key);
    const items = allItems.length ? allItems : group.items;
    const proj = projects.find((p) => p.directory === group.key);
    const count = items.length;
    const ok = window.confirm(
      `Delete project "${group.name}"?\n\nThis removes ${count} chat${count === 1 ? "" : "s"} from MultiAgent${
        proj ? ` and unregisters the workspace "${proj.name}"` : ""
      }.${proj ? " Files on disk are not touched." : ""} Original CLI history is not modified.`,
    );
    if (!ok) return;
    await deleteConversations(items);
    if (proj) await removeProject(proj.id);
    pushToast(`Project "${group.name}" deleted`, "info");
    await loadAllChats();
  };

  const countForProvider = (id: ProviderId) => allChats.filter((c) => c.providerId === id).length;

  const navItems = [
    { key: "workspace", icon: "chat_bubble", label: "Chat", active: view === "workspace", onClick: () => setView("workspace") },
    { key: "history", icon: "history", label: "History", active: view === "history", onClick: () => setView("history") },
    { key: "projects", icon: "folder_open", label: "Projects", active: view === "projects", onClick: () => setView("projects") },
    { key: "providers", icon: "hub", label: "Agents", active: view === "providers", onClick: () => setView("providers") },
    { key: "shell", icon: "terminal", label: "Shell", active: view === "shell", onClick: () => setView("shell") },
  ];

  const renderChatRow = (c: Conversation, opts: { showTime?: boolean; projectChild?: boolean } = {}) => {
    const { showTime = true, projectChild = false } = opts;
    const isActive = activeView === "workspace" && activeConversationId === c.id;
    const isRunningHere = running.some((r) => r.conversationId === c.id);
    return (
      <button
        key={c.id}
        type="button"
        title={c.title}
        onClick={() => openConversation(c)}
        onContextMenu={(e) => openChatMenu(e, c)}
        className={`w-full flex items-start justify-between gap-gutter-sm px-gutter-sm py-1.5 rounded-md text-left transition-colors duration-state-change ease-state-change ${
          isActive ? "bg-light-surface-container-lowest border border-light-outline-variant" : "hover:bg-light-surface-container border border-transparent"
        }`}
      >
        <span className="flex items-start gap-1.5 min-w-0 flex-1">
          {isRunningHere && <span className="w-1.5 h-1.5 rounded-full bg-brand animate-pulse shrink-0 mt-[7px]" aria-hidden="true" />}
          <span
            className={`font-label text-label-sm leading-snug line-clamp-2 ${
              projectChild && !isActive ? "text-light-on-surface-variant" : "text-light-on-surface"
            }`}
          >
            {c.title || "Untitled conversation"}
          </span>
        </span>
        {showTime && <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-px">{relativeTime(c.updatedAt)}</span>}
      </button>
    );
  };

  if (collapsed) {
    return (
      <aside className="w-[56px] shrink-0 flex flex-col items-center bg-light-surface-container-low border-r border-light-outline-variant py-2 gap-1 overflow-y-auto">
        <button type="button" onClick={toggleSidebar} className="w-8 h-8 rounded inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container" title="Expand sidebar">
          <Ms name="menu_open" className="text-[17px]" />
        </button>
        <div className="w-7 h-px bg-light-outline-variant my-1" />
        {providers.map((p) => {
          const active = p.id === activeProvider && view !== "shell";
          const isRunning = running.some((r) => r.providerId === p.id);
          return (
            <button
              key={p.id}
              type="button"
              title={`${p.name} — ${p.installed ? (p.version ? `v${p.version}` : "installed") : "not installed"}`}
              onClick={() => selectProvider(p.id)}
              className={`relative w-8 h-8 rounded inline-flex items-center justify-center transition-colors ${
                active ? "bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface" : "border border-transparent text-light-on-surface-variant hover:bg-light-surface-container"
              }`}
            >
              <ProviderLogo id={p.id} name={p.name} className="w-3.5 h-3.5" />
              {isRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-light-secondary animate-pulse" />}
            </button>
          );
        })}
        <div className="w-7 h-px bg-light-outline-variant my-1" />
        {navItems.map((item) => (
          <button
            key={item.key}
            type="button"
            title={item.label}
            onClick={item.onClick}
            className={`w-8 h-8 rounded inline-flex items-center justify-center transition-colors ${
              item.active ? "bg-light-surface-container text-light-on-surface" : "text-light-on-surface-variant hover:bg-light-surface-container"
            }`}
          >
            <Ms name={item.icon} className="text-[16px]" />
          </button>
        ))}
      </aside>
    );
  }

  return (
    <aside
      className="relative shrink-0 border-r border-light-outline-variant bg-light-surface-container-low flex flex-col min-h-0"
      style={{ width: sidebarWidth }}
    >
      {/* Provider icon tabs + active summary */}
      <div className="px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-sm">
        <div id="provider-tablist" role="tablist" aria-label="CLI Providers" className="flex items-center justify-between gap-gutter-xs">
          {providers.map((p) => {
            const active = p.id === activeProvider && view !== "shell";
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
                className={`relative inline-flex items-center justify-center w-6 h-6 rounded transition-colors duration-state-change ease-state-change shrink-0 ${
                  active ? "bg-light-surface-container-low text-light-on-surface" : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <ProviderLogo id={p.id} name={p.name} className="w-3.5 h-3.5" />
                {isRunning && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-light-secondary" aria-hidden="true" />}
                {!p.installed && !isRunning && <span className="absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full bg-light-outline-variant" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-gutter-sm">
          <span className="font-label text-label-lg text-light-on-surface truncate">{provider?.name ?? "OpenCode"}</span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums truncate">
            {provider ? `${provider.executable?.split("/").pop() || provider.id}${provider.version ? ` · v${provider.version}` : provider.installed ? "" : " · not found"}` : ""}
          </span>
        </div>
      </div>

      {/* 5-tab workspace nav strip (icon only) */}
      <nav aria-label="Sidebar sections" className="px-gutter-sm py-gutter-xs border-b border-light-outline-variant grid grid-cols-5 gap-gutter-xs bg-light-surface-container-lowest">
        {navItems.map((item) => (
          <button
            key={item.key}
            type="button"
            title={item.label}
            aria-label={item.label}
            onClick={item.onClick}
            className={`flex items-center justify-center py-1.5 rounded transition-colors duration-state-change ease-state-change ${
              item.active ? "bg-light-surface-container-low text-light-on-surface" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
            }`}
          >
            <Ms name={item.icon} className="text-[16px]" />
          </button>
        ))}
      </nav>

      {view === "shell" ? (
        <>
          {/* Opened terminals header */}
          <div className="px-gutter-md py-gutter-sm border-b border-light-outline-variant flex items-center justify-between gap-gutter-xs">
            <div className="flex items-center gap-gutter-xs min-w-0">
              <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">Opened Terminals</span>
              <span className="font-mono text-mono-sm px-1.5 py-0.5 rounded bg-light-surface-container text-light-on-surface tabular-nums">{terminalTabs.length}</span>
            </div>
            <button
              type="button"
              title="New terminal"
              aria-label="New terminal"
              onClick={() => launchTerminal({ kind: "shell" })}
              className="inline-flex items-center justify-center w-6 h-6 rounded text-light-primary hover:bg-light-surface-container transition-colors"
            >
              <Ms name="add" className="text-[15px]" />
            </button>
          </div>

          {/* Opened terminals list */}
          <div id="opened-terminals-list" className="flex-1 overflow-y-auto px-gutter-sm py-gutter-sm flex flex-col gap-0.5">
            {terminalTabs.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">No terminals open yet.</p>}
            {terminalTabs.map((t) => {
              const isSelected = t.id === activeTerminalId;
              const live = t.started && !t.exited;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTerminal(t.id)}
                  className={`w-full text-left px-gutter-sm py-1.5 rounded flex items-center justify-between gap-gutter-xs transition-colors duration-state-change ease-state-change ${
                    isSelected ? "bg-light-surface-container-lowest border border-light-outline-variant" : "hover:bg-light-surface-container border border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-gutter-xs min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${live ? "bg-success" : "bg-light-outline"}`} aria-hidden="true" />
                    <div className="flex flex-col min-w-0">
                      <span className="font-mono text-mono-sm text-light-on-surface truncate">{t.title}</span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant truncate">{shortPath(t.cwd)}</span>
                    </div>
                  </div>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">{t.pid ?? "—"}</span>
                </button>
              );
            })}
          </div>

          {/* Shell footer */}
          <div className="px-gutter-md py-gutter-xs border-t border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {runningShells} shell{runningShells === 1 ? "" : "s"} active
              </span>
            </div>
            <span className="font-mono text-mono-sm text-light-on-surface-variant truncate">{shellInfo.shell}</span>
          </div>
        </>
      ) : view === "workspace" ? (
        <>
          {/* CHAT: all chats across every provider — just title + last edited */}
          <div className="px-gutter-md pt-gutter-sm pb-gutter-sm border-b border-light-outline-variant flex flex-col gap-gutter-xs">
            <button
              type="button"
              onClick={() => {
                setView("workspace");
                newConversation();
              }}
              className="w-full flex items-center justify-between px-gutter-sm py-1.5 rounded text-light-primary hover:bg-light-surface-container transition-colors duration-state-change ease-state-change"
              title="New session (⌘N)"
            >
              <span className="flex items-center gap-gutter-xs">
                <Ms name="edit_square" className="text-[15px]" />
                <span className="font-label text-label-lg">New session</span>
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">⌘N</span>
            </button>
            <label className="block relative">
              <span className="sr-only">Filter chats</span>
              <Ms name="search" className="text-[14px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter chats..."
                className="w-full pl-8 pr-gutter-sm py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>
          </div>

          <div className="px-gutter-md pt-gutter-sm pb-gutter-xs flex items-center justify-between">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">All Chats</span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {filter.trim() ? `${sortedChats.filter((c) => `${c.title} ${c.preview ?? ""} ${c.projectPath ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase())).length} / ${sortedChats.length}` : sortedChats.length}
            </span>
          </div>

          <div id="session-history-list" className="flex-1 flex flex-col gap-0.5 overflow-y-auto min-h-0 px-gutter-sm pb-gutter-sm">
            {sortedChats
              .filter((c) => {
                const q = filter.trim().toLowerCase();
                return !q || `${c.title} ${c.preview ?? ""} ${c.projectPath ?? ""}`.toLowerCase().includes(q);
              })
              .map((c) => renderChatRow(c))}
            {sortedChats.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">No chats yet.</p>}
          </div>
        </>
      ) : view === "projects" ? (
        <>
          {/* PROJECTS: collapsible chats grouped by project */}
          <div className="px-gutter-md pt-gutter-sm pb-gutter-xs flex items-center justify-between gap-2">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant truncate" title={`Chats grouped by project for ${provider?.name ?? "the active agent"}`}>
              Chats by Project
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleAllGroups}
                disabled={chatsByProject.length === 0}
                aria-label={anyGroupExpanded ? "Collapse all projects" : "Expand all projects"}
                title={anyGroupExpanded ? "Collapse all projects" : "Expand all projects"}
                className="inline-flex items-center justify-center w-5 h-5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container disabled:opacity-35"
              >
                <Ms name={anyGroupExpanded ? "unfold_less" : "unfold_more"} className="text-[14px]" />
              </button>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {filter.trim() ? `${projectChats.length} / ${providerChats.length}` : providerChats.length}
              </span>
            </div>
          </div>
          <div className="px-gutter-sm pb-gutter-xs shrink-0">
            <label className="block relative">
              <span className="sr-only">Filter projects and chats</span>
              <Ms name="search" className="text-[14px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter projects & chats..."
                className="w-full pl-8 pr-gutter-sm py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>
          </div>
          <div id="session-history-list" className="flex-1 flex flex-col gap-0.5 overflow-y-auto min-h-0 px-gutter-sm pb-gutter-sm">
            {chatsByProject.map((group) => {
              const isCollapsed = collapsedGroups.has(group.key);
              const groupTitle =
                group.key === "__none__"
                  ? "No project"
                  : group.key === "__multica__"
                    ? "Multica agent workspaces (task chats and issue runs)"
                    : group.key;
              return (
                <div key={group.key} className="flex flex-col pb-1">
                  <button
                    type="button"
                    onClick={() => toggleProjectGroup(group.key)}
                    onContextMenu={(e) => openProjectMenu(e, group)}
                    aria-expanded={!isCollapsed}
                    title={`${groupTitle} — right-click to rename or delete`}
                    className="w-full flex items-center justify-between gap-2 px-2 pt-2 pb-1 rounded hover:bg-light-surface-container text-left transition-colors"
                  >
                    <span className="flex items-center gap-1 min-w-0 text-light-on-surface">
                      <Ms name={isCollapsed ? "chevron_right" : "expand_more"} className="text-[14px] text-light-on-surface-variant shrink-0" />
                      <Ms name={group.key === "__multica__" ? "layers" : "folder"} className="text-[14px] text-light-on-surface-variant shrink-0" />
                      <span className="font-label text-label-sm truncate">{group.name}</span>
                    </span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">{group.items.length}</span>
                  </button>
                  {!isCollapsed && (
                    <div className="ml-4 pl-2.5 flex flex-col gap-0.5 border-l border-light-outline-variant">
                      {group.items.map((c) => renderChatRow(c, { showTime: false, projectChild: true }))}
                    </div>
                  )}
                </div>
              );
            })}
            {chatsByProject.length === 0 && (
              <p className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">
                {providerChats.length ? "No chats match this filter." : `No ${provider?.name ?? "agent"} chats imported yet.`}
              </p>
            )}
          </div>
        </>
      ) : view === "history" ? (
        <>
          {/* HISTORY: sources rail */}
          <div className="px-gutter-md pt-gutter-sm pb-gutter-xs flex items-center justify-between">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">History Sources</span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{sortedChats.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto px-gutter-sm pb-gutter-sm flex flex-col gap-0.5">
            {providers.map((p) => {
              const count = countForProvider(p.id) || p.historyCount || 0;
              return (
                <div
                  key={p.id}
                  className="w-full flex items-center justify-between gap-2 px-2 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <ProviderLogo id={p.id} name={p.name} className="w-3.5 h-3.5 text-light-on-surface shrink-0" />
                    <span className="flex flex-col min-w-0">
                      <span className="font-label text-label-sm text-light-on-surface truncate">{p.name}</span>
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        {p.installed ? `${count} chat${count === 1 ? "" : "s"}` : "Not installed"}
                      </span>
                    </span>
                  </span>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${p.installed ? "bg-success" : "bg-light-outline-variant"}`} aria-hidden="true" />
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {/* AGENTS / PROVIDERS: selected provider history */}
          <div className="px-gutter-md pt-gutter-sm pb-gutter-sm border-b border-light-outline-variant flex flex-col gap-gutter-xs">
            <button
              type="button"
              onClick={() => {
                setView("workspace");
                newConversation();
              }}
              className="w-full flex items-center justify-between px-gutter-sm py-1.5 rounded text-light-primary hover:bg-light-surface-container transition-colors duration-state-change ease-state-change"
              title="New session (⌘N)"
            >
              <span className="flex items-center gap-gutter-xs">
                <Ms name="edit_square" className="text-[15px]" />
                <span className="font-label text-label-lg">New session</span>
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">⌘N</span>
            </button>
            <label className="block relative">
              <span className="sr-only">Filter session history</span>
              <Ms name="search" className="text-[14px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter sessions..."
                className="w-full pl-8 pr-gutter-sm py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>
          </div>

          <div className="px-gutter-md pt-gutter-sm pb-gutter-xs flex items-center justify-between">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">{provider?.name ?? "Provider"} History</span>
          </div>

          <div id="session-history-list" className="flex-1 flex flex-col gap-0.5 overflow-y-auto min-h-0 px-gutter-sm pb-gutter-sm">
            {loading && sessions.length === 0 && (
              <div className="flex items-center gap-2 px-2 py-3 text-light-on-surface-variant font-body text-body-sm">
                <Ms name="progress_activity" className="text-[14px] animate-spin" />
                Loading history…
              </div>
            )}
            {!loading && filtered.length === 0 && (
              <p className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">
                {sessions.length === 0 ? (provider?.capabilities.history ? "No sessions discovered yet." : `${provider?.name ?? "This provider"} does not expose a history interface.`) : "No matching sessions."}
              </p>
            )}
            {filtered.map((s) => {
              const isActive = activeView === "workspace" && view === "providers" && activeConversationId === s.id;
              const isRunningHere = running.some((r) => r.conversationId === s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openConversation(s)}
                  onContextMenu={(e) => openChatMenu(e, s)}
                  className={`w-full flex flex-col gap-0.5 px-gutter-sm py-1.5 rounded text-left transition-colors duration-state-change ease-state-change ${
                    isActive ? "bg-light-surface-container-lowest border border-light-outline-variant" : "hover:bg-light-surface-container border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="font-label text-label-sm text-light-on-surface leading-snug truncate flex-1">{s.title || "Untitled conversation"}</span>
                    {isRunningHere && <Ms name="progress_activity" className="text-[14px] text-light-primary animate-spin shrink-0" />}
                  </span>
                  <span className="flex items-center justify-between gap-2 font-label text-label-sm text-light-on-surface-variant">
                    <span className="truncate">{s.source === "local" ? "live session" : s.model || "imported"}</span>
                    <span className="tabular-nums shrink-0">{relativeTime(s.updatedAt)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {view !== "shell" && (
        <div className="px-gutter-md py-gutter-xs border-t border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-xs min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />
            <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums truncate">{lastChecked ? `Synced ${relativeTime(lastChecked)}` : "Not synced yet"}</span>
          </div>
          <button
            type="button"
            onClick={() => provider && loadHistory(activeProvider, true)}
            className="font-mono text-mono-sm text-light-on-surface-variant hover:text-light-on-surface truncate max-w-[110px]"
            title={`${historyPath || "history"} — click to refresh`}
          >
            {historyPath || "~/.local/share"}
          </button>
        </div>
      )}

      {/* Right-click context menu for project groups and chats */}
      {ctxMenu && (
        <div
          role="menu"
          className="fixed z-[130] w-48 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay py-1"
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 120) }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 pt-1 pb-1 font-mono text-[10px] text-light-on-surface-variant truncate">
            {ctxMenu.kind === "project" ? `${ctxMenu.name} · ${ctxMenu.items.length} chat${ctxMenu.items.length === 1 ? "" : "s"}` : ctxMenu.conv.title || "Untitled chat"}
          </div>
          {ctxMenu.kind === "project" ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low"
                onClick={() => beginRename({ kind: "project", key: ctxMenu.key, current: ctxMenu.name, value: ctxMenu.name })}
              >
                <Ms name="edit" className="text-[14px] text-light-on-surface-variant" /> Rename project…
              </button>
              <button
                type="button"
                role="menuitem"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-error hover:bg-light-error-container/50"
                onClick={() => handleDeleteProject({ key: ctxMenu.key, name: ctxMenu.name, items: ctxMenu.items })}
              >
                <Ms name="delete" className="text-[14px]" /> Delete project…
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-on-surface hover:bg-light-surface-container-low"
                onClick={() => beginRename({ kind: "chat", conv: ctxMenu.conv, current: ctxMenu.conv.title || "Untitled conversation", value: ctxMenu.conv.title || "Untitled conversation" })}
              >
                <Ms name="edit" className="text-[14px] text-light-on-surface-variant" /> Rename chat…
              </button>
              <button
                type="button"
                role="menuitem"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left font-body text-[13px] text-light-error hover:bg-light-error-container/50"
                onClick={() => handleDeleteChat(ctxMenu.conv)}
              >
                <Ms name="delete" className="text-[14px]" /> Delete chat…
              </button>
            </>
          )}
        </div>
      )}

      {/* Inline rename modal (Electron has no window.prompt) */}
      {renameDialog && (
        <div className="fixed inset-0 z-[140] bg-black/30 flex items-start justify-center pt-[18vh] px-4" onClick={() => setRenameDialog(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitRename();
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-3 flex flex-col gap-2.5"
            role="dialog"
            aria-modal="true"
            aria-label={renameDialog.kind === "project" ? "Rename project" : "Rename chat"}
          >
            <div className="flex items-center gap-1.5">
              <Ms name={renameDialog.kind === "project" ? "folder" : "chat_bubble"} className="text-[15px] text-brand shrink-0" />
              <span className="font-label text-[13px] text-light-on-surface flex-1">{renameDialog.kind === "project" ? "Rename project" : "Rename chat"}</span>
              <button type="button" aria-label="Close" onClick={() => setRenameDialog(null)} className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container">
                <Ms name="close" className="text-[14px]" />
              </button>
            </div>
            <p className="font-body text-[11.5px] leading-snug text-light-on-surface-variant">
              {renameDialog.kind === "project"
                ? "Changes the display name in MultiAgent. Folders and provider history are not modified."
                : "Changes the display title in MultiAgent. The original provider history is not modified."}
            </p>
            <input
              autoFocus
              type="text"
              value={renameDialog.value}
              maxLength={renameDialog.kind === "project" ? 120 : 200}
              onChange={(e) => setRenameDialog({ ...renameDialog, value: e.target.value, error: undefined })}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRenameDialog(null);
              }}
              aria-label={renameDialog.kind === "project" ? "Project name" : "Chat title"}
              placeholder={renameDialog.kind === "project" ? "Project name" : "Chat title"}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-[13px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
            />
            {renameDialog.error && <span className="font-body text-[11.5px] text-light-error">{renameDialog.error}</span>}
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button type="button" onClick={() => setRenameDialog(null)} className="px-2.5 py-1 rounded border border-light-outline-variant font-label text-[12px] text-light-on-surface hover:bg-light-surface-container-low">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!renameDialog.value.trim() || renameDialog.value.replace(/\s+/g, " ").trim() === renameDialog.current}
                className="px-2.5 py-1 rounded bg-brand text-white font-label text-[12px] hover:opacity-90 disabled:opacity-40"
              >
                Rename
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Drag-to-resize edge (double-click resets to default width) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuemin={208}
        aria-valuemax={420}
        aria-valuenow={Math.round(sidebarWidth)}
        title="Drag to resize sidebar · double-click to reset"
        onMouseDown={startResize}
        onDoubleClick={() => setSidebarWidth(264, true)}
        className={`absolute -right-[3px] top-0 bottom-0 w-[6px] cursor-col-resize z-40 transition-colors ${
          resizing ? "bg-brand/50" : "hover:bg-brand/35"
        }`}
      />
    </aside>
  );
}
