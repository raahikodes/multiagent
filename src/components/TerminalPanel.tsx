"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { bridge, hasBridge } from "@/lib/bridge";
import type { TerminalTab } from "@/lib/store";
import "@xterm/xterm/css/xterm.css";

function TerminalInstance({ tab }: { tab: TerminalTab }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const markStarted = useApp((s) => s.markTerminalStarted);
  const pushToast = useApp((s) => s.pushToast);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || !hasBridge() || startedRef.current) return;
    startedRef.current = true;
    let disposed = false;
    let term: import("@xterm/xterm").Terminal | null = null;
    let fit: any = null;
    const cleanups: (() => void)[] = [];

    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
      ]);
      if (disposed || !containerRef.current) return;
      term = new Terminal({
        cursorBlink: true,
        cursorStyle: "bar",
        fontFamily: '"SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace',
        fontSize: 12.5,
        lineHeight: 1.35,
        letterSpacing: 0.2,
        scrollback: 6000,
        theme: {
          background: "#0a0d12",
          foreground: "#d6deea",
          cursor: "#7c5cff",
          cursorAccent: "#0a0d12",
          selectionBackground: "rgba(124, 92, 255, 0.35)",
          black: "#1b2230",
          red: "#f87171",
          green: "#34d399",
          yellow: "#fbbf24",
          blue: "#60a5fa",
          magenta: "#c084fc",
          cyan: "#22d3ee",
          white: "#d6deea",
          brightBlack: "#4b5563",
          brightRed: "#fca5a5",
          brightGreen: "#6ee7b7",
          brightYellow: "#fde68a",
          brightBlue: "#93c5fd",
          brightMagenta: "#d8b4fe",
          brightCyan: "#67e8f9",
          brightWhite: "#f8fafc",
        },
        allowProposedApi: true,
      });
      fit = new FitAddon();
      term.loadAddon(fit);
      try {
        term.loadAddon(new WebLinksAddon());
      } catch {
        /* optional */
      }
      term.open(containerRef.current);
      fit.fit();
      term.writeln(`\x1b[38;5;141mMultiAgent terminal\x1b[0m · ${tab.kind === "agent" ? "agent session" : "shell session"} · ${tab.cwd}`);
      term.writeln("");
      markStarted(tab.id);

      const res = await bridge().terminal.create({
        id: tab.id,
        title: tab.title,
        kind: tab.kind,
        providerId: tab.providerId,
        cwd: tab.cwd,
        cols: term.cols,
        rows: term.rows,
        command: tab.command,
        args: tab.args,
      });
      if (!res) {
        term.writeln("\x1b[31mFailed to start terminal process.\x1b[0m");
        return;
      }

      const offData = bridge().terminal.onData(({ id, data }) => {
        if (id === tab.id && term) term.write(data);
      });
      const offExit = bridge().terminal.onExit(({ id, code }) => {
        if (id !== tab.id || !term) return;
        term.writeln(`\r\n\x1b[38;5;245m[process exited with code ${code}]\x1b[0m`);
      });
      cleanups.push(offData, offExit);

      const inputDisp = term.onData((data) => bridge().terminal.write(tab.id, data));
      cleanups.push(() => inputDisp.dispose());

      const resize = () => {
        try {
          if (!fit || !term || !containerRef.current || containerRef.current.offsetParent === null) return;
          fit.fit();
          bridge().terminal.resize(tab.id, term.cols, term.rows);
        } catch {
          /* ignore */
        }
      };
      const ro = new ResizeObserver(() => resize());
      ro.observe(containerRef.current);
      cleanups.push(() => ro.disconnect());
      const onWinResize = () => resize();
      window.addEventListener("resize", onWinResize);
      cleanups.push(() => window.removeEventListener("resize", onWinResize));
    })().catch((err) => {
      pushToast(`Terminal error: ${err?.message ?? err}`, "error");
    });

    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
      try {
        term?.dispose();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  return <div className="terminal-instance" ref={containerRef} />;
}

export function TerminalPanel() {
  const open = useApp((s) => s.terminalOpen);
  const tabs = useApp((s) => s.terminalTabs);
  const height = useApp((s) => s.terminalHeight);
  const activeTabId = tabs.length ? tabs[tabs.length - 1].id : null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const toggleTerminal = useApp((s) => s.toggleTerminal);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const closeTerminalTab = useApp((s) => s.closeTerminalTab);
  const setTerminalHeight = useApp((s) => s.setTerminalHeight);
  const providers = useApp((s) => s.providers);
  const activeProvider = useApp((s) => s.activeProvider);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const projects = useApp((s) => s.projects);
  const [agentMenu, setAgentMenu] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (activeTabId && !tabs.some((t) => t.id === selectedId)) setSelectedId(activeTabId);
  }, [activeTabId, selectedId, tabs]);

  const current = selectedId ?? activeTabId;
  const project = projects.find((p) => p.id === activeProjectId);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const next = window.innerHeight - e.clientY;
      setTerminalHeight(Math.max(120, Math.min(window.innerHeight - 200, next)));
    };
    const onUp = () => setDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, setTerminalHeight]);

  return (
    <div className="terminal-panel" style={{ height, display: open ? "flex" : "none" }}>
      <div className="terminal-resize" onMouseDown={() => setDragging(true)} title="Drag to resize terminal" />
      <div className="terminal-head">
        {tabs.map((t) => {
          const p = t.providerId ? providers.find((x) => x.id === t.providerId) : null;
          return (
            <button
              key={t.id}
              className={`terminal-tab ${current === t.id ? "active" : ""}`}
              onClick={() => setSelectedId(t.id)}
              title={`${t.title}${t.cwd ? ` · ${t.cwd}` : ""}`}
            >
              {p ? <ProviderGlyph provider={p} size="sm" /> : <Icon name="terminal" size={12} />}
              <span className="tab-title">{t.title}</span>
              {t.kind === "agent" && (
                <span className="pill cyan" style={{ fontSize: 8.5, padding: "0 5px" }}>
                  agent
                </span>
              )}
              <span
                role="button"
                tabIndex={0}
                style={{ display: "inline-flex", opacity: 0.6, marginLeft: 2 }}
                title="Close terminal tab"
                onClick={(e) => {
                  e.stopPropagation();
                  if (current === t.id) {
                    const remaining = tabs.filter((x) => x.id !== t.id);
                    setSelectedId(remaining.length ? remaining[remaining.length - 1].id : null);
                  }
                  closeTerminalTab(t.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") closeTerminalTab(t.id);
                }}
              >
                <Icon name="close" size={11} />
              </span>
            </button>
          );
        })}
        <button
          className="icon-btn"
          title="New shell terminal"
          onClick={() => launchTerminal({ kind: "shell", cwd: project?.directory })}
        >
          <Icon name="plus" size={14} />
        </button>
        <div style={{ position: "relative" }}>
          <button
            className={`btn btn-sm btn-ghost`}
            onClick={() => setAgentMenu((v) => !v)}
            title="Launch an agent's native interactive CLI"
            style={{ marginLeft: 2 }}
          >
            <Icon name="providers" size={12} />
            Agent CLI
            <Icon name="chevron" size={11} style={{ transform: agentMenu ? "rotate(180deg)" : "none" }} />
          </button>
          {agentMenu && (
            <div
              style={{
                position: "absolute",
                bottom: 32,
                left: 0,
                zIndex: 50,
                background: "#121722",
                border: "1px solid var(--border-strong)",
                borderRadius: 11,
                padding: 6,
                minWidth: 210,
                boxShadow: "var(--shadow)",
              }}
            >
              {providers
                .filter((p) => p.installed)
                .map((p) => (
                  <button
                    key={p.id}
                    className="palette-item"
                    style={{ width: "100%" }}
                    onClick={() => {
                      setAgentMenu(false);
                      launchTerminal({
                        kind: "agent",
                        providerId: p.id,
                        title: `${p.name} CLI`,
                        command: p.resolvedPath ?? undefined,
                        cwd: project?.directory,
                      });
                    }}
                  >
                    <ProviderGlyph provider={p} size="sm" />
                    <span className="palette-item-title" style={{ flex: 1 }}>
                      {p.name}
                    </span>
                    {p.version && <span className="tiny muted">v{p.version}</span>}
                  </button>
                ))}
              {providers.filter((p) => p.installed).length === 0 && (
                <div className="tiny muted" style={{ padding: 8 }}>
                  No agent CLIs detected.
                </div>
              )}
            </div>
          )}
        </div>
        <div style={{ flex: 1 }} />
        <span className="tiny muted" style={{ marginRight: 6 }}>
          {project ? project.directory : "~"}
        </span>
        <button className="icon-btn" title="Minimize terminal" onClick={() => toggleTerminal(false)}>
          <Icon name="chevron" size={14} />
        </button>
      </div>
      <div className="terminal-body">
        {tabs.length === 0 ? (
          <div className="terminal-empty">
            <Icon name="terminal" size={16} />
            <span>No terminals open.</span>
            <button className="btn btn-sm btn-primary" onClick={() => launchTerminal({ kind: "shell", cwd: project?.directory })}>
              <Icon name="plus" size={12} /> New shell
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                const p = providers.find((x) => x.id === activeProvider);
                launchTerminal({ kind: "agent", providerId: activeProvider, title: `${p?.name ?? "Agent"} CLI`, command: p?.resolvedPath ?? undefined, cwd: project?.directory });
              }}
            >
              <Icon name="play" size={11} /> Launch {providers.find((x) => x.id === activeProvider)?.name ?? "agent"} CLI
            </button>
          </div>
        ) : (
          tabs.map((t) => (
            <div key={t.id} style={{ display: current === t.id ? "block" : "none", width: "100%", height: "100%" }}>
              <TerminalInstance tab={t} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
