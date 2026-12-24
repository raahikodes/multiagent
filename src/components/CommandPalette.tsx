"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon } from "./Icon";
import { Icon as UiIcon } from "./Icon";
import { ProviderGlyph } from "./Icon";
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
      { id: "act-new", section: "Actions", title: "New conversation", sub: "Start a fresh session with the active agent", icon: <UiIcon name="plus" size={14} />, shortcut: "⌘N", run: () => { setOpen(false); newConversation(); } },
      { id: "act-history", section: "Actions", title: "Open unified history", sub: "Browse and search every agent conversation", icon: <UiIcon name="history" size={14} />, shortcut: "⌘⇧H", run: () => { setOpen(false); setView("history"); } },
      { id: "act-projects", section: "Actions", title: "Open projects", sub: "Manage shared project workspaces", icon: <UiIcon name="projects" size={14} />, shortcut: "⌘⇧P", run: () => { setOpen(false); setView("projects"); } },
      { id: "act-providers", section: "Actions", title: "Open provider dashboard", sub: "Detect CLIs, verify auth, view capabilities", icon: <UiIcon name="providers" size={14} />, shortcut: "⌘⇧A", run: () => { setOpen(false); setView("providers"); } },
      { id: "act-terminal", section: "Actions", title: "Open shell terminal", sub: "New interactive shell in the active project", icon: <UiIcon name="terminal" size={14} />, shortcut: "⌘`", run: () => { setOpen(false); launchTerminal({ kind: "shell", cwd: useApp.getState().projects.find((p) => p.id === useApp.getState().activeProjectId)?.directory }); } },
      { id: "act-agent-term", section: "Actions", title: "Launch active agent CLI in terminal", sub: "Native interactive session", icon: <UiIcon name="play" size={14} />, run: () => { setOpen(false); const s = useApp.getState(); const p = s.providers.find((x) => x.id === s.activeProvider); launchTerminal({ kind: "agent", providerId: s.activeProvider, command: p?.resolvedPath ?? undefined }); } },
      { id: "act-sidebar", section: "Actions", title: "Toggle sidebar", icon: <UiIcon name="sidebar" size={14} />, shortcut: "⌘B", run: () => { setOpen(false); toggleSidebar(); } },
      { id: "act-panel", section: "Actions", title: "Toggle context panel", icon: <UiIcon name="panel" size={14} />, shortcut: "⌘⇧B", run: () => { setOpen(false); toggleRightPanel(); } },
    ];

    const providerItems: PaletteItem[] = providers
      .filter((p) => p.id !== "custom" || p.installed)
      .map((p, i) => ({
        id: `prov-${p.id}`,
        section: "Agents",
        title: `Switch to ${p.name}`,
        sub: p.installed ? `${p.version ? `v${p.version}` : "installed"} · ${p.tagline}` : "Not installed",
        icon: <ProviderGlyph provider={p} size="sm" />,
        shortcut: `⌘${i + 1}`,
        run: () => { setOpen(false); setView("workspace"); setActiveProvider(p.id as ProviderId); },
      }));

    const projectList = projectHits ?? projects;
    const projectItems: PaletteItem[] = projectList.map((p: any) => ({
      id: `proj-${p.id}`,
      section: "Projects",
      title: p.name,
      sub: p.directory,
      icon: <UiIcon name="folder" size={14} />,
      run: () => { setOpen(false); setActiveProject(p.id); setView("workspace"); },
    }));

    const convSource = convs;
    const convItems: PaletteItem[] = convSource
      .filter((c) => !q || c.title.toLowerCase().includes(q) || (c.preview ?? "").toLowerCase().includes(q) || (c.projectPath ?? "").toLowerCase().includes(q))
      .slice(0, q ? 12 : 7)
      .map((c) => {
        const p = providers.find((x) => x.id === c.providerId);
        return {
          id: `conv-${c.id}`,
          section: q ? "Conversations" : "Recent conversations",
          title: c.title,
          sub: `${p?.name ?? c.providerId} · ${relativeTime(c.updatedAt)}${c.preview ? ` · ${truncate(c.preview, 60)}` : ""}`,
          icon: p ? <ProviderGlyph provider={p} size="sm" /> : <UiIcon name="message" size={14} />,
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
        icon: p ? <ProviderGlyph provider={p} size="sm" /> : <UiIcon name="message" size={14} />,
        run: () => { setOpen(false); openConversation(h.conversation); },
      };
    });

    const filteredActions = q
      ? actions.filter((a) => a.title.toLowerCase().includes(q) || (a.sub ?? "").toLowerCase().includes(q))
      : actions;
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
    <div className="modal-backdrop" style={{ paddingTop: "12vh" }} onClick={() => setOpen(false)}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations, messages, projects, agents or run a command…"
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
          {loading && <span className="spinner" />}
          <span className="kbd-hint">ESC</span>
        </div>
        <div className="palette-results" ref={listRef}>
          {items.length === 0 && (
            <div style={{ padding: 24, textAlign: "center", color: "var(--text-2)", fontSize: 12.5 }}>
              No results for “{query}”. Try searching for a project, agent or message content.
            </div>
          )}
          {grouped.map(([section, sectionItems]) => (
            <div key={section}>
              <div className="palette-section">{section}</div>
              {sectionItems.map((item) => {
                flatIndex++;
                const myIndex = flatIndex;
                return (
                  <button
                    key={item.id}
                    data-idx={myIndex}
                    className={`palette-item ${selected === myIndex ? "selected" : ""}`}
                    onMouseMove={() => setSelected(myIndex)}
                    onClick={() => item.run()}
                  >
                    <span style={{ width: 22, display: "inline-flex", justifyContent: "center" }}>{item.icon}</span>
                    <span className="palette-item-main">
                      <div className="palette-item-title">{item.title}</div>
                      {item.sub && <div className="palette-item-sub">{item.sub}</div>}
                    </span>
                    {item.shortcut && <span className="kbd-hint">{item.shortcut}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette-foot">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
          <span style={{ marginLeft: "auto" }}>{items.length} results · Global search across all providers</span>
        </div>
      </div>
    </div>
  );
}
