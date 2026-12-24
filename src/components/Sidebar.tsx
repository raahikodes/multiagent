"use client";

import { useApp, useActiveProvider } from "@/lib/store";
import { Icon } from "./Icon";
import { ProviderGlyph } from "./Icon";
import { basename, formatTokens } from "@/lib/format";
import type { ProviderId } from "@/shared/types";

export function Sidebar() {
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const view = useApp((s) => s.view);
  const providers = useApp((s) => s.providers);
  const activeProvider = useApp((s) => s.activeProvider);
  const conversations = useApp((s) => s.conversations);
  const running = useApp((s) => s.running);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const contextUsage = useApp((s) => s.contextUsage);
  const setView = useApp((s) => s.setView);
  const setActiveProvider = useApp((s) => s.setActiveProvider);
  const newConversation = useApp((s) => s.newConversation);
  const toggleSidebar = useApp((s) => s.toggleSidebar);
  const setActiveProject = useApp((s) => s.setActiveProject);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const terminalOpen = useApp((s) => s.terminalOpen);
  const setPaletteOpen = useApp((s) => s.setPaletteOpen);
  const activeProject = projects.find((p) => p.id === activeProjectId);
  const commands = providers.filter((p) => p.id !== "custom" || p.installed);

  const totalConversations = Object.values(conversations).reduce((n, list) => n + (list?.length ?? 0), 0);

  const selectProvider = (id: ProviderId) => {
    setView("workspace");
    setActiveProvider(id);
  };

  const usagePct = (() => {
    if (!contextUsage) return 0;
    const total = contextUsage.input + contextUsage.output;
    return total > 0 ? Math.min(100, Math.round((total / 200_000) * 100)) : 0;
  })();

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-top">
        <div className="brand-mark">MA</div>
        {!collapsed && (
          <div className="brand-text">
            <div className="brand-name">MultiAgent</div>
            <div className="brand-sub">Unified AI Workspace</div>
          </div>
        )}
        <button className="icon-btn" onClick={toggleSidebar} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <Icon name="sidebar" size={16} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <button
          className="nav-item"
          style={{ marginTop: 6, background: "linear-gradient(135deg, rgba(124,92,255,.2), rgba(34,211,238,.08))", border: "1px solid rgba(124,92,255,.3)", color: "#e9e4ff", fontWeight: 600 }}
          onClick={() => newConversation()}
          title="New conversation (⌘N)"
        >
          <Icon name="plus" size={15} />
          {!collapsed && (
            <>
              <span className="nav-label">New conversation</span>
              <span className="kbd-hint">⌘N</span>
            </>
          )}
        </button>

        <div style={{ marginTop: 8 }}>
          {[
            { key: "workspace", label: "Workspace", icon: "workspace" as const },
            { key: "history", label: "History", icon: "history" as const, badge: totalConversations || undefined },
            { key: "projects", label: "Projects", icon: "projects" as const, badge: projects.length || undefined },
            { key: "providers", label: "Providers", icon: "providers" as const },
          ].map((item) => (
            <button
              key={item.key}
              className={`nav-item ${view === item.key ? "active" : ""}`}
              onClick={() => setView(item.key as any)}
              title={item.label}
            >
              <Icon name={item.icon} size={15} />
              {!collapsed && <span className="nav-label">{item.label}</span>}
              {!collapsed && item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
            </button>
          ))}
          <button className={`nav-item ${terminalOpen ? "active" : ""}`} onClick={() => toggleTerminal()} title="Toggle terminal (⌘`)">
            <Icon name="terminal" size={15} />
            {!collapsed && (
              <>
                <span className="nav-label">Terminal</span>
                <span className="kbd-hint">⌘`</span>
              </>
            )}
          </button>
          <button className="nav-item" onClick={() => setPaletteOpen(true)} title="Command palette (⌘K)">
            <Icon name="command" size={15} />
            {!collapsed && (
              <>
                <span className="nav-label">Command palette</span>
                <span className="kbd-hint">⌘K</span>
              </>
            )}
          </button>
        </div>

        <div className="side-section-label">
          {!collapsed && <span>Agents</span>}
          {!collapsed && (
            <button title="Manage providers" onClick={() => setView("providers")}>
              <Icon name="gear" size={12} />
            </button>
          )}
        </div>

        {commands.map((p, idx) => {
          const active = activeProvider === p.id && view === "workspace";
          const providerRunning = running.filter((r) => r.providerId === p.id);
          const recentCount = conversations[p.id]?.length ?? 0;
          return (
            <button
              key={p.id}
              className={`provider-item ${active ? "active" : ""}`}
              onClick={() => selectProvider(p.id)}
              title={`${p.name} — ${p.installed ? p.version ?? "installed" : "not installed"}${idx < 8 ? ` (⌘${idx + 1})` : ""}`}
              style={collapsed ? { justifyContent: "center", padding: "8px 0" } : undefined}
            >
              <ProviderGlyph provider={p} size="md" />
              {!collapsed && (
                <>
                  <div className="provider-main">
                    <div className="provider-name-row">
                      <span className="provider-name">{p.name}</span>
                      {active && usagePct > 0 && (
                        <span style={{ fontSize: 9.5, color: "#67e8f9", fontFamily: "var(--font-mono)" }} title="Context usage">{usagePct}%</span>
                      )}
                    </div>
                    <div className="provider-meta">
                      <span
                        className={`status-dot ${p.health}`}
                        style={{ width: 6, height: 6 }}
                      />
                      <span>
                        {p.installed
                          ? providerRunning.length > 0
                            ? `Running · ${providerRunning.length}`
                            : p.version
                              ? `v${p.version}`
                              : "Installed"
                          : "Not installed"}
                      </span>
                      {p.installed && recentCount > 0 && <span>· {recentCount} chats</span>}
                    </div>
                  </div>
                  <div className="provider-indicators">
                    {providerRunning.length > 0 ? (
                      <span className="running-pulse" title="Task running" />
                    ) : (
                      <span className="kbd-hint" style={{ opacity: 0.65 }}>⌘{idx + 1}</span>
                    )}
                  </div>
                </>
              )}
              {collapsed && providerRunning.length > 0 && (
                <span className="running-pulse" style={{ position: "absolute", right: 4, top: 4 }} />
              )}
            </button>
          );
        })}

        {!collapsed && (
          <>
            <div className="side-section-label">
              <span>Recent</span>
              <button title="New conversation" onClick={() => newConversation()}>
                <Icon name="plus" size={12} />
              </button>
            </div>
            {(conversations[activeProvider] ?? []).slice(0, 6).map((c) => (
              <button
                key={c.id}
                className="nav-item"
                style={{ padding: "6px 9px", fontSize: 12 }}
                title={c.title}
                onClick={async () => {
                  setView("workspace");
                  const { openConversation } = useApp.getState();
                  await openConversation(c);
                }}
              >
                <span
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: "50%",
                    background: providers.find((p) => p.id === c.providerId)?.color ?? "#64748b",
                    flexShrink: 0,
                  }}
                />
                <span className="nav-label" style={{ fontWeight: 400 }}>
                  {c.title}
                </span>
              </button>
            ))}
            {(conversations[activeProvider]?.length ?? 0) === 0 && (
              <div style={{ fontSize: 11.5, color: "var(--text-3)", padding: "4px 9px", lineHeight: 1.5 }}>
                No recent conversations for this agent yet.
              </div>
            )}
          </>
        )}
      </div>

      <div className="sidebar-footer">
        {!collapsed && (
          <div className="project-quick" style={{ cursor: "default" }}>
            <Icon name="folder" size={14} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="pq-name">{activeProject?.name ?? "No project selected"}</div>
              <div className="pq-path" title={activeProject?.directory}>
                {activeProject ? basename(activeProject.directory) : "Select a workspace directory"}
              </div>
            </div>
            <select
              className="select-chip"
              style={{ maxWidth: 78, padding: "3px 20px 3px 6px", fontSize: 10.5 }}
              value={activeProjectId ?? ""}
              onChange={(e) => setActiveProject(e.target.value || null)}
              aria-label="Switch project"
            >
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {!collapsed && (
          <div className="flex-between" style={{ padding: "0 4px", fontSize: 10.5, color: "var(--text-3)" }}>
            <span>{providers.filter((p) => p.installed).length} of {providers.length} agents detected</span>
            <span>{formatTokens(totalConversations)} convs</span>
          </div>
        )}
      </div>
    </aside>
  );
}
