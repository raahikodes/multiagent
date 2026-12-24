"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { dateGroup, formatTokens, relativeTime, shortPath, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { Conversation, Message, ProviderId } from "@/shared/types";

type SortKey = "recent" | "oldest" | "updated";

export function HistoryView() {
  const providers = useApp((s) => s.providers);
  const projects = useApp((s) => s.projects);
  const openConversation = useApp((s) => s.openConversation);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const toggleArchive = useApp((s) => s.toggleArchive);
  const deleteLocal = useApp((s) => s.deleteLocal);
  const pushToast = useApp((s) => s.pushToast);
  const refreshKey = useApp((s) => s.running.length);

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

  return (
    <div className="view-scroll">
      <div className="view-inner">
        <div className="view-header">
          <div>
            <h1 className="view-title">Conversation History</h1>
            <p className="view-subtitle">
              Every conversation across {providers.filter((p) => p.installed).length} installed agents — imported read-only from native CLI storage, plus sessions created here.
            </p>
          </div>
          <button className="btn" onClick={refresh}>
            <Icon name="refresh" size={14} />
            Re-index history
          </button>
        </div>

        <div className="search-row">
          <div className="search-input-wrap">
            <Icon name="search" size={14} />
            <input
              className="input with-icon"
              placeholder="Search titles, message content, projects…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select className="select-chip" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} title="Filter by project">
            <option value="all">All projects</option>
            <option value="__none">No project</option>
            {projectOptions.map((d) => (
              <option key={d} value={d}>
                {shortPath(d)}
              </option>
            ))}
          </select>
          <select className="select-chip" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} title="Sort">
            <option value="updated">Recently updated</option>
            <option value="recent">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </div>

        <div className="chips-row">
          <button className={`filter-chip ${providerFilter === "all" ? "active" : ""}`} onClick={() => setProviderFilter("all")}>
            All agents
            <span className="nav-badge">{Object.values(providerCounts).reduce((a, b) => a + b, 0)}</span>
          </button>
          {providers.map((p) => (
            <button
              key={p.id}
              className={`filter-chip ${providerFilter === p.id ? "active" : ""}`}
              onClick={() => setProviderFilter(p.id)}
              title={p.installed ? p.name : `${p.name} (not installed)`}
              style={{ opacity: p.installed || providerCounts[p.id] ? 1 : 0.55 }}
            >
              <ProviderGlyph provider={p} size="sm" />
              {p.name}
              {providerCounts[p.id] ? <span className="nav-badge">{providerCounts[p.id]}</span> : null}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button className={`filter-chip ${favoritesOnly ? "active" : ""}`} onClick={() => setFavoritesOnly((v) => !v)}>
            <Icon name="star" size={11} /> Pinned
          </button>
          <button className={`filter-chip ${showArchived ? "active" : ""}`} onClick={() => setShowArchived((v) => !v)}>
            <Icon name="archive" size={11} /> Archived
          </button>
        </div>

        {messageHits.length > 0 && query.trim().length >= 2 && (
          <div style={{ marginBottom: 20 }}>
            <div className="date-group-label" style={{ marginTop: 0 }}>
              Message matches {searching ? "· searching…" : `· ${messageHits.length}`}
            </div>
            {messageHits.slice(0, 8).map((hit, i) => {
              const p = providerMap.get(hit.conversation.providerId);
              return (
                <div
                  key={`${hit.message.id}-${i}`}
                  className="conv-card"
                  onClick={() => openConversation(hit.conversation)}
                  style={{ padding: "9px 12px" }}
                >
                  {p && <ProviderGlyph provider={p} size="sm" />}
                  <div className="conv-card-main">
                    <div className="conv-card-title" style={{ fontSize: 12.5 }}>
                      <span className="title-text">{hit.conversation.title}</span>
                      <span className="pill" style={{ fontSize: 9.5 }}>{hit.message.role}</span>
                    </div>
                    <div className="tiny" style={{ color: "var(--text-1)", lineHeight: 1.5 }}>
                      …{highlight(truncate(hit.message.content.replace(/\s+/g, " "), 220), query.trim())}…
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="flex" style={{ justifyContent: "center", padding: 50, color: "var(--text-2)" }}>
            <span className="spinner" /> Indexing provider histories…
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-list">
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-1)", marginBottom: 6 }}>No conversations match</div>
            {all.length === 0
              ? "No local provider history was discovered yet. Use your installed CLI agents, then re-index history."
              : "Try clearing filters or searching for a different term."}
          </div>
        ) : (
          grouped.map(([group, items]) => (
            <div key={group}>
              <div className="date-group-label">
                {group} · {items.length}
              </div>
              {items.map((c) => {
                const p = providerMap.get(c.providerId);
                return (
                  <div key={c.id} className="conv-card" onClick={() => openConversation(c)}>
                    {p ? <ProviderGlyph provider={p} size="lg" status={p.health} /> : null}
                    <div className="conv-card-main">
                      <div className="conv-card-title">
                        <span className="title-text">{c.title || "Untitled conversation"}</span>
                        {c.source === "local" && <span className="pill cyan">live</span>}
                        {c.source === "imported" && <span className="pill">imported</span>}
                        {c.archived && <span className="pill amber">archived</span>}
                      </div>
                      {c.preview && <div className="conv-card-preview">{c.preview}</div>}
                      <div className="conv-card-meta">
                        <span className="meta-item" style={{ color: p?.color }}>
                          {p?.name ?? c.providerId}
                        </span>
                        <span className="meta-item">
                          <Icon name="clock" size={11} />
                          updated {relativeTime(c.updatedAt)}
                        </span>
                        <span className="meta-item">
                          <Icon name="message" size={11} />
                          {c.messageCount} messages
                        </span>
                        {c.projectPath && (
                          <span className="meta-item" title={c.projectPath}>
                            <Icon name="folder" size={11} />
                            {shortPath(c.projectPath)}
                          </span>
                        )}
                        {c.model && <span className="meta-item">{c.model}</span>}
                        {(c.tokens?.input || c.tokens?.output) ? (
                          <span className="meta-item">
                            <Icon name="tokens" size={11} />
                            {formatTokens((c.tokens.input ?? 0) + (c.tokens.output ?? 0))} tokens
                          </span>
                        ) : null}
                        {c.resumable && <span className="meta-item" style={{ color: "#6ee7b7" }}>resumable</span>}
                      </div>
                    </div>
                    <div className="conv-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className={`icon-btn ${c.favorite ? "starred" : ""}`}
                        title={c.favorite ? "Unpin" : "Pin to top"}
                        onClick={() => {
                          toggleFavorite(c);
                          setAll((prev) => prev.map((x) => (x.id === c.id ? { ...x, favorite: !x.favorite } : x)));
                        }}
                      >
                        <Icon name="star" size={14} />
                      </button>
                      <button
                        className={`icon-btn ${c.archived ? "archived" : ""}`}
                        title={c.archived ? "Unarchive" : "Archive locally"}
                        onClick={() => {
                          toggleArchive(c);
                          setAll((prev) => prev.map((x) => (x.id === c.id ? { ...x, archived: !x.archived } : x)));
                        }}
                      >
                        <Icon name="archive" size={14} />
                      </button>
                      {c.source === "local" && (
                        <button
                          className="icon-btn"
                          title="Delete local conversation"
                          onClick={() => {
                            deleteLocal(c);
                            setAll((prev) => prev.filter((x) => x.id !== c.id));
                          }}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={() => openConversation(c)}>
                        Open
                        <Icon name="handoff" size={12} />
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

function highlight(text: string, query: string) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark style={{ background: "rgba(124,92,255,.35)", color: "var(--text-0)", borderRadius: 3, padding: "0 2px" }}>
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}
