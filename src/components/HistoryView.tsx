"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo, StatusBadge } from "./ProviderLogo";
import { dateGroup, formatTokens, relativeTime, shortPath, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Conversation, Message, ProviderId } from "@/shared/types";

type SortKey = "recent" | "oldest" | "updated";

function highlight(text: string, query: string) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-light-surface-container-highest text-light-on-surface rounded px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

export function HistoryView() {
  const providers = useApp((s) => s.providers);
  const projects = useApp((s) => s.projects);
  const openConversation = useApp((s) => s.openConversation);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const toggleArchive = useApp((s) => s.toggleArchive);
  const deleteLocal = useApp((s) => s.deleteLocal);
  const pushToast = useApp((s) => s.pushToast);

  const [all, setAll] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState<ProviderId | "all">("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [sort, setSort] = useState<SortKey>("updated");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [messageHits, setMessageHits] = useState<{ conversation: Conversation; message: Message }[]>([]);
  const [searching, setSearching] = useState(false);
  const [syncedAt, setSyncedAt] = useState<number>(Date.now());

  const load = async (fresh = false) => {
    if (!hasBridge()) return;
    const data = await bridge().history.all(fresh);
    const prefs = await bridge().prefs.get();
    setAll(
      data.map((c: Conversation) => ({
        ...c,
        favorite: Boolean(prefs.favorites?.[c.id]),
        archived: Boolean(prefs.archived?.[c.id]) || c.archived,
      })),
    );
    setSyncedAt(Date.now());
    setLoading(false);
  };

  useEffect(() => {
    load(false);
  }, []);

  useEffect(() => {
    if (!hasBridge()) return;
    const q = query.trim();
    if (q.length < 2) {
      setMessageHits([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await bridge().history.search({ query: q, providers: providerFilter === "all" ? undefined : [providerFilter] });
        setMessageHits(res.messages ?? []);
      } catch {
        setMessageHits([]);
      } finally {
        setSearching(false);
      }
    }, 320);
    return () => clearTimeout(t);
  }, [query, providerFilter]);

  const providerMap = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = all.filter((c) => {
      if (!showArchived && c.archived) return false;
      if (favoritesOnly && !c.favorite) return false;
      if (providerFilter !== "all" && c.providerId !== providerFilter) return false;
      if (projectFilter !== "all") {
        if (projectFilter === "__none" ? Boolean(c.projectPath) : c.projectPath !== projectFilter) return false;
      }
      if (q) {
        const hay = `${c.title} ${c.preview} ${c.projectPath ?? ""} ${c.model ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === "recent") return b.createdAt - a.createdAt;
      if (sort === "oldest") return a.createdAt - b.createdAt;
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }, [all, query, providerFilter, projectFilter, sort, favoritesOnly, showArchived]);

  const grouped = useMemo(() => {
    const map = new Map<string, Conversation[]>();
    for (const c of filtered) {
      const key = dateGroup(sort === "recent" ? c.createdAt : c.updatedAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
    }
    return [...map.entries()];
  }, [filtered, sort]);

  const projectOptions = useMemo(() => {
    const dirs = new Set<string>();
    all.forEach((c) => c.projectPath && dirs.add(c.projectPath));
    projects.forEach((p) => dirs.add(p.directory));
    return [...dirs];
  }, [all, projects]);

  const providerCounts = useMemo(() => {
    const m: Record<string, number> = {};
    all.forEach((c) => {
      if (!c.archived || showArchived) m[c.providerId] = (m[c.providerId] ?? 0) + 1;
    });
    return m;
  }, [all, showArchived]);

  const refresh = async () => {
    if (!hasBridge()) return;
    setLoading(true);
    await bridge().history.invalidate();
    await load(true);
    pushToast("History re-indexed from provider storage", "success");
  };

  const totalCount = Object.values(providerCounts).reduce((x, y) => x + y, 0);
  return (
    <div className="flex-1 overflow-y-auto flex flex-col min-w-0">
      <div className="px-gutter-xl py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-md shrink-0">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <h1 className="font-title text-title-md text-light-on-surface whitespace-nowrap">Conversation History</h1>
          <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant shrink-0">
            <span className="font-mono text-mono-sm tabular-nums">{totalCount} chats</span>
          </span>
        </div>
        <div className="flex items-center gap-gutter-xs shrink-0">
          <span className="hidden lg:inline-flex items-center gap-1 px-gutter-sm py-1 rounded bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm">
            <Ms name="schedule" className="text-[15px]" />
            Synced {relativeTime(syncedAt)}
          </span>
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm transition-colors"
          >
            <Ms name="sync" className="text-[15px]" />
            Re-index
          </button>
        </div>
      </div>

      <div className="px-gutter-xl py-gutter-lg flex flex-col">
        <div className="flex flex-wrap items-center gap-2 mb-gutter-md">
          <div className="relative flex-1 min-w-[240px]">
            <Ms name="search" className="text-[15px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, message content, projects…"
              className="w-full pl-8 pr-2 py-1.5 rounded bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="relay-select px-gutter-sm py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface focus:border-light-primary focus:outline-none max-w-[230px]"
            title="Filter by project"
          >
            <option value="all">All projects</option>
            <option value="__none">No project</option>
            {projectOptions.map((d) => (
              <option key={d} value={d}>
                {shortPath(d)}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="relay-select px-gutter-sm py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface focus:border-light-primary focus:outline-none"
            title="Sort"
          >
            <option value="updated">Recently updated</option>
            <option value="recent">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 mb-gutter-lg">
          <button
            type="button"
            onClick={() => setProviderFilter("all")}
            className={`inline-flex items-center gap-1.5 px-gutter-sm py-1 rounded-full border font-label text-label-sm transition-colors ${
              providerFilter === "all" ? "bg-light-primary text-light-on-primary border-light-primary" : "bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant hover:text-light-on-surface"
            }`}
          >
            All agents
            <span className={`tabular-nums ${providerFilter === "all" ? "text-white/80" : "text-light-outline"}`}>{Object.values(providerCounts).reduce((a, b) => a + b, 0)}</span>
          </button>
          {providers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProviderFilter(p.id)}
              title={p.installed ? p.name : `${p.name} (not installed)`}
              className={`inline-flex items-center gap-1.5 px-gutter-sm py-1 rounded-full border font-label text-label-sm transition-colors ${
                providerFilter === p.id ? "bg-light-primary text-light-on-primary border-light-primary" : "bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant hover:text-light-on-surface"
              } ${!p.installed && !providerCounts[p.id] ? "opacity-50" : ""}`}
            >
              <ProviderLogo id={p.id} name={p.name} className="w-3.5 h-3.5" />
              {p.name}
              {providerCounts[p.id] ? <span className={`tabular-nums ${providerFilter === p.id ? "text-white/80" : "text-light-outline"}`}>{providerCounts[p.id]}</span> : null}
            </button>
          ))}
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`inline-flex items-center gap-1 px-gutter-sm py-1 rounded-full border font-label text-label-sm transition-colors ${
              favoritesOnly ? "bg-warning-container text-on-warning-container border-warning/40" : "bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant hover:text-light-on-surface"
            }`}
          >
            <Ms name="keep" filled={favoritesOnly} className="text-[15px]" /> Pinned
          </button>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`inline-flex items-center gap-1 px-gutter-sm py-1 rounded-full border font-label text-label-sm transition-colors ${
              showArchived ? "bg-light-secondary-container text-light-on-secondary-container border-light-secondary/40" : "bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant hover:text-light-on-surface"
            }`}
          >
            <Ms name="archive" className="text-[15px]" /> Archived
          </button>
        </div>

        {messageHits.length > 0 && query.trim().length >= 2 && (
          <div className="mb-gutter-lg">
            <div className="font-label text-label-sm uppercase tracking-[0.06em] text-light-on-surface-variant mb-2">Message matches {searching ? "· searching…" : `· ${messageHits.length}`}</div>
            {messageHits.slice(0, 8).map((hit, i) => {
              const p = providerMap.get(hit.conversation.providerId);
              return (
                <button
                  key={`${hit.message.id}-${i}`}
                  type="button"
                  onClick={() => openConversation(hit.conversation)}
                  className="w-full flex items-center gap-2.5 p-2.5 mb-1.5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary text-left transition-colors"
                >
                  {p && <ProviderLogo id={p.id} name={p.name} className="w-4 h-4 text-light-on-surface-variant shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-label text-label-lg text-light-on-surface truncate">{hit.conversation.title}</span>
                      <StatusBadge tone="neutral">{hit.message.role}</StatusBadge>
                    </div>
                    <div className="font-body text-body-sm text-light-on-surface-variant truncate">…{highlight(truncate(hit.message.content.replace(/\s+/g, " "), 220), query.trim())}…</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-light-on-surface-variant font-body text-body-sm">
            <Ms name="progress_activity" className="text-[18px] text-light-primary animate-spin" /> Indexing provider histories…
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-light-outline-variant p-12 text-center">
            <div className="font-title text-title-md text-light-on-surface mb-1">No conversations match</div>
            <div className="font-body text-body-sm text-light-on-surface-variant">
              {all.length === 0 ? "No local provider history was discovered yet. Use your installed CLI agents, then re-index history." : "Try clearing filters or searching for a different term."}
            </div>
          </div>
        ) : (
          grouped.map(([group, items]) => (
            <div key={group}>
              <div className="font-label text-label-sm uppercase tracking-[0.06em] text-light-on-surface-variant mt-5 mb-2 px-0.5">
                {group} · {items.length}
              </div>
              {items.map((c) => {
                const p = providerMap.get(c.providerId);
                return (
                  <div
                    key={c.id}
                    onClick={() => openConversation(c)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") openConversation(c);
                    }}
                    className="flex items-center gap-3 p-3 mb-1.5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary transition-colors cursor-pointer"
                  >
                    <span className="w-9 h-9 rounded bg-light-surface-container border border-light-outline-variant inline-flex items-center justify-center text-light-on-surface-variant shrink-0">
                      {p ? <ProviderLogo id={p.id} name={p.name} className="w-[18px] h-[18px]" /> : <Ms name="chat_bubble" className="text-[18px]" />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-title text-title-md text-light-on-surface truncate max-w-full">{c.title || "Untitled conversation"}</span>
                        {c.source === "local" && <StatusBadge tone="secondary">live</StatusBadge>}
                        {c.source === "imported" && <StatusBadge tone="neutral">imported</StatusBadge>}
                        {c.archived && <StatusBadge tone="warning">archived</StatusBadge>}
                        {c.resumable && <StatusBadge tone="success">resumable</StatusBadge>}
                      </div>
                      {c.preview && <div className="font-body text-body-sm text-light-on-surface-variant truncate mt-0.5">{c.preview}</div>}
                      <div className="flex items-center gap-3 flex-wrap mt-1 font-label text-[11px] text-light-on-surface-variant">
                        <span className="inline-flex items-center gap-1 text-light-primary">
                          {p?.name ?? c.providerId}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Ms name="schedule" className="text-[15px]" /> updated {relativeTime(c.updatedAt)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Ms name="chat_bubble" className="text-[15px]" /> {c.messageCount} messages
                        </span>
                        {c.projectPath && (
                          <span className="inline-flex items-center gap-1" title={c.projectPath}>
                            <Ms name="folder_open" className="text-[15px]" /> {shortPath(c.projectPath)}
                          </span>
                        )}
                        {c.model && <span>{c.model}</span>}
                        {(c.tokens?.input || c.tokens?.output) ? <span>{formatTokens((c.tokens.input ?? 0) + (c.tokens.output ?? 0))} tokens</span> : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        title={c.favorite ? "Unpin" : "Pin to top"}
                        onClick={() => {
                          toggleFavorite(c);
                          setAll((prev) => prev.map((x) => (x.id === c.id ? { ...x, favorite: !x.favorite } : x)));
                        }}
                        className={`inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container ${c.favorite ? "text-warning" : "text-light-on-surface-variant"}`}
                      >
                        <Ms name="keep" filled={c.favorite} className="text-[15px]" />
                      </button>
                      <button
                        type="button"
                        title={c.archived ? "Unarchive" : "Archive locally"}
                        onClick={() => {
                          toggleArchive(c);
                          setAll((prev) => prev.map((x) => (x.id === c.id ? { ...x, archived: !x.archived } : x)));
                        }}
                        className={`inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container ${c.archived ? "text-light-secondary" : "text-light-on-surface-variant"}`}
                      >
                        <Ms name="archive" className="text-[15px]" />
                      </button>
                      {c.source === "local" && (
                        <button
                          type="button"
                          title="Delete local conversation"
                          onClick={() => {
                            deleteLocal(c);
                            setAll((prev) => prev.filter((x) => x.id !== c.id));
                          }}
                          className="inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-error"
                        >
                          <Ms name="delete" className="text-[15px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openConversation(c)}
                        className="ml-1 inline-flex items-center gap-1 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm"
                      >
                        Open
                        <Ms name="arrow_forward" className="text-[15px]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
