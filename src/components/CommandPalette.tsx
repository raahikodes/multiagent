"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { relativeTime, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Conversation, ProviderId } from "@/shared/types";

interface PaletteItem {
  id: string;
  section: string;
  title: string;
  sub?: string;
  icon?: React.ReactNode;
  shortcut?: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const setOpen = useApp((s) => s.setPaletteOpen);
  const providers = useApp((s) => s.providers);
  const projects = useApp((s) => s.projects);
  const openConversation = useApp((s) => s.openConversation);
  const setActiveProvider = useApp((s) => s.setActiveProvider);
  const setView = useApp((s) => s.setView);
  const newConversation = useApp((s) => s.newConversation);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const toggleRightPanel = useApp((s) => s.toggleRightPanel);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const theme = useApp((s) => s.theme);
  const toggleTheme = useApp((s) => s.toggleTheme);

  const [query, setQuery] = useState("");
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [projectHits, setProjectHits] = useState<any[] | null>(null);
  const [messageHits, setMessageHits] = useState<{ conversation: Conversation; message: any }[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setMessageHits([]);
      setProjectHits(null);
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 30);
    setLoading(true);
    if (hasBridge()) {
      bridge()
        .history.all()
        .then(setConvs)
        .finally(() => setLoading(false));
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setMessageHits([]);
      setProjectHits(null);
      return;
    }
    const t = setTimeout(async () => {
      if (!hasBridge()) return;
      try {
        const res = await bridge().history.search({ query: q });
        setMessageHits(res.messages?.slice(0, 6) ?? []);
        setProjectHits(res.projects ?? []);
      } catch {
        setMessageHits([]);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [query, open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const actions: PaletteItem[] = [
      { id: "act-theme", section: "Actions", title: theme === "dark" ? "Switch to light mode" : "Switch to dark mode", sub: "Toggle the workspace appearance", icon: <Ms name={theme === "dark" ? "light_mode" : "dark_mode"} className="text-[16px]" />, shortcut: "⌘⇧L", run: () => { setOpen(false); toggleTheme(); } },
      { id: "act-new", section: "Actions", title: "New session", sub: "Start a fresh session with the active agent", icon: <Ms name="edit_square" className="text-[16px]" />, shortcut: "⌘N", run: () => { setOpen(false); setView("workspace"); newConversation(); } },
      { id: "act-history", section: "Actions", title: "Open unified history", sub: "Browse and search every agent conversation", icon: <Ms name="history" className="text-[16px]" />, shortcut: "⌘⇧H", run: () => { setOpen(false); setView("history"); } },
      { id: "act-projects", section: "Actions", title: "Open projects", sub: "Manage shared project workspaces", icon: <Ms name="folder_copy" className="text-[16px]" />, shortcut: "⌘⇧P", run: () => { setOpen(false); setView("projects"); } },
      { id: "act-providers", section: "Actions", title: "Open provider dashboard", sub: "Detect CLIs, verify auth, view capabilities", icon: <Ms name="hub" className="text-[16px]" />, shortcut: "⌘⇧A", run: () => { setOpen(false); setView("providers"); } },
      { id: "act-terminal", section: "Actions", title: "Open shell terminal", sub: "New interactive shell in the active project", icon: <Ms name="terminal" className="text-[16px]" />, shortcut: "⌘`", run: () => { setOpen(false); launchTerminal({ kind: "shell", cwd: useApp.getState().projects.find((p) => p.id === useApp.getState().activeProjectId)?.directory }); } },
      { id: "act-addcli", section: "Actions", title: "Add CLI provider", sub: "Register another local agent CLI", icon: <Ms name="add" className="text-[16px]" />, run: () => { setOpen(false); useApp.getState().setAddCliOpen(true); } },
      { id: "act-handoff", section: "Actions", title: "Handoff to another agent", sub: "Continue this conversation with explicit context", icon: <Ms name="swap_horiz" className="text-[16px]" />, run: () => { setOpen(false); useApp.getState().openHandoff(); } },
      { id: "act-compare", section: "Actions", title: "Compare agents", sub: "Ask multiple agents the same prompt side by side", icon: <Ms name="compare_arrows" className="text-[16px]" />, run: () => { setOpen(false); useApp.getState().openCompare(""); } },
      { id: "act-sidebar", section: "Actions", title: "Collapse sidebar", icon: <Ms name="menu_open" className="text-[16px]" />, shortcut: "⌘B", run: () => { setOpen(false); toggleSidebar(); } },
      { id: "act-panel", section: "Actions", title: "Toggle context panel", icon: <Ms name="right_panel_close" className="text-[16px]" />, shortcut: "⌘⇧B", run: () => { setOpen(false); toggleRightPanel(); } },
    ];

    const providerItems: PaletteItem[] = providers.map((p, i) => ({
      id: `prov-${p.id}`,
      section: "Agents",
      title: `Switch to ${p.name}`,
      sub: p.installed ? `${p.executable}${p.version ? ` · v${p.version}` : ""} · ${p.tagline}` : "Not installed",
      icon: <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />,
      shortcut: i < 8 ? `⌘${i + 1}` : undefined,
      run: () => { setOpen(false); setView("workspace"); setActiveProvider(p.id as ProviderId); },
    }));

    const projectList = projectHits ?? projects;
    const projectItems: PaletteItem[] = projectList.map((p: any) => ({
      id: `proj-${p.id}`,
      section: "Projects",
      title: p.name,
      sub: p.directory,
      icon: <Ms name="folder_open" className="text-[16px]" />,
      run: () => { setOpen(false); setActiveProject(p.id); setView("workspace"); },
    }));

    const convItems: PaletteItem[] = convs
      .filter((c) => !q || c.title.toLowerCase().includes(q) || (c.preview ?? "").toLowerCase().includes(q) || (c.projectPath ?? "").toLowerCase().includes(q))
      .slice(0, q ? 12 : 7)
      .map((c) => {
        const p = providers.find((x) => x.id === c.providerId);
        return {
          id: `conv-${c.id}`,
          section: q ? "Conversations" : "Recent conversations",
          title: c.title,
          sub: `${p?.name ?? c.providerId} · ${relativeTime(c.updatedAt)}${c.preview ? ` · ${truncate(c.preview, 60)}` : ""}`,
          icon: p ? <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" /> : <Ms name="chat_bubble" className="text-[16px]" />,
          run: () => { setOpen(false); openConversation(c); },
        };
      });

    const messageItems: PaletteItem[] = messageHits.map((h, i) => {
      const p = providers.find((x) => x.id === h.conversation.providerId);
      return {
        id: `msg-${h.message.id}-${i}`,
        section: "Message matches",
        title: h.conversation.title,
        sub: `${p?.name ?? ""} · ${truncate(h.message.content.replace(/\s+/g, " "), 90)}`,
        icon: p ? <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" /> : <Ms name="chat_bubble" className="text-[16px]" />,
        run: () => { setOpen(false); openConversation(h.conversation); },
      };
    });

    const filteredActions = q ? actions.filter((a) => a.title.toLowerCase().includes(q) || (a.sub ?? "").toLowerCase().includes(q)) : actions;
    const filteredProviders = q ? providerItems.filter((a) => a.title.toLowerCase().includes(q) || (a.sub ?? "").toLowerCase().includes(q)) : providerItems;
    const filteredProjects = q ? projectItems.filter((a) => a.title.toLowerCase().includes(q) || (a.sub ?? "").toLowerCase().includes(q)) : projectItems;

    return [...messageItems, ...convItems, ...filteredProjects, ...filteredProviders, ...filteredActions];
  }, [query, convs, projectHits, projects, providers, messageHits]);

  useEffect(() => {
    setSelected(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector(`[data-idx="${selected}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, items, open]);

  if (!open) return null;

  const grouped = items.reduce<[string, PaletteItem[]][]>((acc, item) => {
    const last = acc[acc.length - 1];
    if (last && last[0] === item.section) last[1].push(item);
    else acc.push([item.section, [item]]);
    return acc;
  }, []);

  let flatIndex = -1;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-light-inverse-surface/30 p-gutter-lg pt-[11vh] animate-fade-up" onClick={() => setOpen(false)}>
      <div className="w-full max-w-xl rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay overflow-hidden flex flex-col max-h-[70vh]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-gutter-md py-gutter-md border-b border-light-outline-variant text-light-on-surface-variant">
          <Ms name="search" className="text-[17px]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sessions, messages, projects, agents or run a command…"
            className="flex-1 bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-outline focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                items[selected]?.run();
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
          />
          {loading && <Ms name="progress_activity" className="text-[16px] text-light-primary animate-spin" />}
          <span className="font-mono text-[10.5px] text-light-outline border border-light-outline-variant rounded px-1 leading-4">ESC</span>
        </div>
        <div className="overflow-y-auto p-2" ref={listRef}>
          {items.length === 0 && (
            <div className="py-10 text-center font-body text-body-sm text-light-on-surface-variant">No results for “{query}”. Try a project, agent or message content.</div>
          )}
          {grouped.map(([section, sectionItems]) => (
            <div key={section}>
              <div className="px-2 pt-3 pb-1 font-label text-[10.5px] uppercase tracking-[0.08em] text-light-outline">{section}</div>
              {sectionItems.map((item) => {
                flatIndex++;
                const myIndex = flatIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-idx={myIndex}
                    className={`w-full flex items-center gap-2.5 px-2 py-2 rounded text-left transition-colors ${
                      selected === myIndex ? "bg-light-surface-container text-light-on-surface" : "text-light-on-surface-variant hover:bg-light-surface-container-low"
                    }`}
                    onMouseMove={() => setSelected(myIndex)}
                    onClick={() => item.run()}
                  >
                    <span className={`w-6 inline-flex justify-center ${selected === myIndex ? "text-light-primary" : "text-light-on-surface-variant"}`}>{item.icon}</span>
                    <span className="flex-1 min-w-0">
                      <div className="font-label text-label-lg text-light-on-surface truncate">{item.title}</div>
                      {item.sub && <div className="font-body text-body-sm text-light-on-surface-variant truncate">{item.sub}</div>}
                    </span>
                    {item.shortcut && <span className="font-mono text-[10.5px] text-light-outline border border-light-outline-variant rounded px-1 leading-4">{item.shortcut}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 px-gutter-md py-2 border-t border-light-outline-variant font-label text-[11px] text-light-outline">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
          <span className="ml-auto">{items.length} results · global search across all providers</span>
        </div>
      </div>
    </div>
  );
}
