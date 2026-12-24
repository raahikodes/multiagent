"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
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
        fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
        fontSize: 12.5,
        lineHeight: 1.4,
        letterSpacing: 0.1,
        scrollback: 6000,
        theme: {
          background: "#FFFFFF",
          foreground: "#11162A",
          cursor: "#6D4AFF",
          cursorAccent: "#FFFFFF",
          selectionBackground: "rgba(109, 74, 255, 0.18)",
          black: "#11162A",
          red: "#BA1A1A",
          green: "#15803D",
          yellow: "#B45309",
          blue: "#5B45E0",
          magenta: "#7F2500",
          cyan: "#006A63",
          white: "#64748B",
          brightBlack: "#64748B",
          brightRed: "#DC2626",
          brightGreen: "#16A34A",
          brightYellow: "#D97706",
          brightBlue: "#1D4ED8",
          brightMagenta: "#A73400",
          brightCyan: "#0E7490",
          brightWhite: "#0B1C30",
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

  return <div className="w-full h-full" ref={containerRef} />;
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
      setTerminalHeight(Math.max(120, Math.min(window.innerHeight - 180, next)));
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
    <div
      className="border-t border-light-outline-variant bg-light-surface-container-lowest flex flex-col shrink-0 relative z-20 shadow-[0_-8px_24px_rgba(11,28,48,0.06)]"
      style={{ height, display: open ? "flex" : "none" }}
    >
      <div className="absolute -top-[3px] left-0 right-0 h-[7px] cursor-ns-resize z-10" onMouseDown={() => setDragging(true)} title="Drag to resize terminal" />
      <div className="h-9 flex items-center gap-1 px-2 border-b border-light-outline-variant bg-light-surface-container-low shrink-0">
        {tabs.map((t) => {
          const p = t.providerId ? providers.find((x) => x.id === t.providerId) : null;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedId(t.id)}
              title={`${t.title}${t.cwd ? ` · ${t.cwd}` : ""}`}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded max-w-[200px] font-label text-label-sm transition-colors ${
                current === t.id ? "bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant shadow-sm" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container border border-transparent"
              }`}
            >
              {p ? <ProviderLogo id={p.id} name={p.name} className="w-3.5 h-3.5" /> : <Ms name="terminal" className="text-[14px]" />}
              <span className="truncate">{t.title}</span>
              {t.kind === "agent" && <span className="px-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-[9.5px] leading-4">agent</span>}
              <span
                role="button"
                tabIndex={0}
                className="inline-flex opacity-60 hover:opacity-100 ml-0.5"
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
                <Ms name="close" className="text-[13px]" />
              </span>
            </button>
          );
        })}
        <button
          type="button"
          title="New shell terminal"
          onClick={() => launchTerminal({ kind: "shell", cwd: project?.directory })}
          className="inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface"
        >
          <Ms name="add" className="text-[17px]" />
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setAgentMenu((v) => !v)}
            title="Launch an agent's native interactive CLI"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm"
          >
            <Ms name="hub" className="text-[14px]" />
            Agent CLI
            <Ms name="expand_more" className="text-[14px]" />
          </button>
          {agentMenu && (
            <div className="absolute bottom-9 left-0 z-50 min-w-[220px] rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-1">
              {providers
                .filter((p) => p.installed)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left hover:bg-light-surface-container-low text-light-on-surface"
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
                    <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />
                    <span className="flex-1 font-label text-label-sm">{p.name}</span>
                    {p.version && <span className="font-mono text-[11px] text-light-on-surface-variant">v{p.version}</span>}
                  </button>
                ))}
              {providers.filter((p) => p.installed).length === 0 && <div className="p-2 font-body text-body-sm text-light-on-surface-variant">No agent CLIs detected.</div>}
            </div>
          )}
        </div>
        <div className="flex-1" />
        <span className="font-mono text-[11px] text-light-on-surface-variant truncate max-w-[320px] mr-1">{project ? project.directory : "~"}</span>
        <button
          type="button"
          title="Minimize terminal"
          onClick={() => toggleTerminal(false)}
          className="inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface"
        >
          <Ms name="keyboard_arrow_down" className="text-[18px]" />
        </button>
      </div>
      <div className="flex-1 min-h-0 relative bg-white">
        {tabs.length === 0 ? (
          <div className="h-full flex items-center justify-center gap-3 px-4 font-body text-body-sm text-light-on-surface-variant">
            <Ms name="terminal" className="text-[20px] text-light-outline" />
            <span>No terminals open.</span>
            <button
              type="button"
              onClick={() => launchTerminal({ kind: "shell", cwd: project?.directory })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm"
            >
              <Ms name="add" className="text-[15px]" /> New shell
            </button>
            <button
              type="button"
              onClick={() => {
                const p = providers.find((x) => x.id === activeProvider);
                launchTerminal({ kind: "agent", providerId: activeProvider, title: `${p?.name ?? "Agent"} CLI`, command: p?.resolvedPath ?? undefined, cwd: project?.directory });
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
            >
              <Ms name="play_arrow" className="text-[15px]" /> Launch {providers.find((x) => x.id === activeProvider)?.name ?? "agent"} CLI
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
