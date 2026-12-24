"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { bridge, hasBridge } from "@/lib/bridge";
import { shortPath } from "@/lib/format";
import type { TerminalTab } from "@/lib/store";
import type { PackageScript } from "@/shared/types";
import "@xterm/xterm/css/xterm.css";

function TerminalInstance({ tab, visible }: { tab: TerminalTab; visible: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const termRef = useRef<import("@xterm/xterm").Terminal | null>(null);
  const fitRef = useRef<any>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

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
          background: "#213145",
          foreground: "#EAF1FF",
          cursor: "#B7C4FF",
          cursorAccent: "#213145",
          selectionBackground: "rgba(183, 196, 255, 0.28)",
          black: "#16263a",
          red: "#FFB4AB",
          green: "#80D5CB",
          yellow: "#FFD59A",
          blue: "#B7C4FF",
          magenta: "#E7B7FF",
          cyan: "#9AF0E5",
          white: "#EAF1FF",
          brightBlack: "#64748B",
          brightRed: "#FFDAD6",
          brightGreen: "#B6F5ED",
          brightYellow: "#FFE7C2",
          brightBlue: "#D3E4FE",
          brightMagenta: "#F3D6FF",
          brightCyan: "#C7FAF3",
          brightWhite: "#FFFFFF",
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
      termRef.current = term;
      fitRef.current = fit;
      if (visibleRef.current) {
        try {
          fit.fit();
        } catch {
          /* ignore */
        }
      }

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
      const st = useApp.getState();
      st.markTerminalStarted(tab.id, { pid: res.pid ?? undefined, shell: st.shellInfo.shell });

      if (tab.bootstrap && tab.kind === "shell") {
        const bins = st.providers
          .filter((p) => p.installed)
          .slice(0, 2)
          .map((p) => (p.id === "antigravity" ? "agy" : p.executable?.split("/").pop() || p.id))
          .filter(Boolean);
        const timers: ReturnType<typeof setTimeout>[] = [];
        const send = (data: string) => {
          if (!disposed) bridge().terminal.write(tab.id, data);
        };
        timers.push(setTimeout(() => send("\x15clear\r"), 850));
        if (bins.length) timers.push(setTimeout(() => send(`${bins.join(" --version && ")} --version\r`), 1500));
        timers.push(setTimeout(() => send("git status -s\r"), 2900));
        cleanups.push(() => timers.forEach(clearTimeout));
      }

      const offData = bridge().terminal.onData(({ id, data }) => {
        if (id === tab.id && term) term.write(data);
      });
      const offExit = bridge().terminal.onExit(({ id, code }) => {
        if (id !== tab.id || !term) return;
        term.writeln(`\r\n\x1b[38;5;245m[process exited with code ${code}]\x1b[0m`);
        useApp.getState().markTerminalExited(tab.id, code);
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
      const ro = new ResizeObserver(() => {
        if (visibleRef.current) resize();
      });
      ro.observe(containerRef.current);
      cleanups.push(() => ro.disconnect());
      const onWinResize = () => visibleRef.current && resize();
      window.addEventListener("resize", onWinResize);
      cleanups.push(() => window.removeEventListener("resize", onWinResize));
      cleanups.push(() => {
        try {
          fitRef.current = null;
          termRef.current = null;
        } catch {
          /* ignore */
        }
      });
      (cleanups as any).__resize = resize;
    })().catch((err) => {
      useApp.getState().pushToast(`Terminal error: ${err?.message ?? err}`, "error");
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

  useEffect(() => {
    if (!visible) return;
    const t1 = setTimeout(() => {
      try {
        if (fitRef.current && containerRef.current?.offsetParent !== null) {
          fitRef.current.fit();
          const term = termRef.current;
          if (term) bridge().terminal.resize(tab.id, term.cols, term.rows);
          term?.focus();
        }
      } catch {
        /* ignore */
      }
    }, 80);
    return () => clearTimeout(t1);
  }, [visible, tab.id]);

  return <div className="w-full flex-1 min-h-0" ref={containerRef} />;
}

export function ShellView({ active: viewActive }: { active: boolean }) {
  const tabs = useApp((s) => s.terminalTabs);
  const activeTerminalId = useApp((s) => s.activeTerminalId);
  const providers = useApp((s) => s.providers);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const shellInfo = useApp((s) => s.shellInfo);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const setActiveTerminal = useApp((s) => s.setActiveTerminal);
  const closeTerminalTab = useApp((s) => s.closeTerminalTab);
  const pushToast = useApp((s) => s.pushToast);
  const [split, setSplit] = useState(false);
  const [scripts, setScripts] = useState<string[]>([]);
  const [promptText, setPromptText] = useState("");
  const autoLaunched = useRef(false);

  const project = projects.find((p) => p.id === activeProjectId);
  const directory = project?.directory || "";

  // Open one real shell automatically the first time the Shell view is shown.
  useEffect(() => {
    if (viewActive && tabs.length === 0 && !autoLaunched.current) {
      autoLaunched.current = true;
      launchTerminal({ kind: "shell", cwd: directory || undefined, bootstrap: true });
    }
  }, [viewActive, tabs.length, directory, launchTerminal]);

  useEffect(() => {
    if (!viewActive || !directory || !hasBridge()) return;
    bridge()
      .projects.scripts(directory)
      .then((res) => setScripts((res.scripts ?? []).map((s: PackageScript) => s.name)))
      .catch(() => setScripts([]));
  }, [viewActive, directory]);

  const activeTab = tabs.find((t) => t.id === activeTerminalId) ?? tabs[tabs.length - 1] ?? null;
  const secondTab = tabs.find((t) => t.id !== activeTab?.id) ?? null;
  const installedAgents = providers.filter((p) => p.installed);

  const quickRuns = useMemo(() => {
    const items: { label: string; cmd: string }[] = [];
    for (const p of installedAgents) {
      const bin = p.id === "antigravity" ? "agy" : p.executable?.split("/").pop() || p.id;
      items.push({ label: bin, cmd: `${bin} --version` });
    }
    items.push({ label: "git status", cmd: "git status -s" });
    if (scripts.includes("test")) items.push({ label: "npm test", cmd: "npm test" });
    else if (scripts.includes("build")) items.push({ label: "npm run build", cmd: "npm run build" });
    return items;
  }, [installedAgents, scripts]);

  const writeToActive = (data: string) => {
    if (!activeTab) return;
    const send = () => bridge().terminal.write(activeTab.id, data);
    if (activeTab.started) send();
    else setTimeout(send, 450);
  };

  const runCommand = (cmd: string) => {
    if (!activeTab) {
      pushToast("Open a terminal first", "info");
      return;
    }
    writeToActive(cmd + "\r");
  };

  const submitPrompt = () => {
    const cmd = promptText.trim();
    if (!cmd) return;
    runCommand(cmd);
    setPromptText("");
  };

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-light-background">
      {/* Shell tab-based header */}
      <div className="px-gutter-md pt-gutter-xs border-b border-light-outline-variant bg-light-surface-container-lowest flex items-end justify-between gap-gutter-md shrink-0">
        <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto">
          <div id="shell-tabs-bar" role="tablist" aria-label="Open terminal tabs" className="flex items-end gap-0.5">
            {tabs.map((t) => {
              const isSelected = t.id === activeTab?.id;
              const live = t.started && !t.exited;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  title={`${t.title} — ${t.cwd}`}
                  onClick={() => setActiveTerminal(t.id)}
                  className={`group inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-t border-t-2 transition-colors duration-state-change ease-state-change font-mono text-mono-sm shrink-0 ${
                    isSelected
                      ? "bg-light-background border-t-light-primary border-x border-x-light-outline-variant text-light-on-surface"
                      : "border-t-transparent text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${live ? "bg-success" : "bg-light-outline"}`} aria-hidden="true" />
                  {t.kind === "agent" && t.providerId && <ProviderLogo id={t.providerId} className="w-3.5 h-3.5" />}
                  <span className="max-w-[180px] truncate">{t.title}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    className="inline-flex items-center justify-center w-4 h-4 rounded opacity-0 group-hover:opacity-100 hover:bg-light-surface-container transition-opacity"
                    title="Close terminal"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTerminalTab(t.id);
                    }}
                  >
                    <Ms name="close" className="text-[13px]" />
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            title="New terminal tab"
            aria-label="New terminal tab"
            onClick={() => launchTerminal({ kind: "shell" })}
            className="inline-flex items-center justify-center w-7 h-7 mb-0.5 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors shrink-0"
          >
            <Ms name="add" className="text-[18px]" />
          </button>
        </div>

        <div className="flex items-center gap-gutter-xs pb-1.5 shrink-0">
          <button
            type="button"
            title="Clear terminal"
            aria-label="Clear terminal"
            onClick={() => runCommand("clear")}
            disabled={!activeTab}
            className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors disabled:opacity-40"
          >
            <Ms name="delete_sweep" className="text-[16px]" />
          </button>
          <button
            type="button"
            title={split ? "Unsplit terminal" : "Split terminal"}
            aria-label="Split terminal"
            aria-pressed={split}
            disabled={tabs.length < 2}
            onClick={() => setSplit((v) => !v)}
            className={`inline-flex items-center justify-center w-6 h-6 rounded transition-colors disabled:opacity-40 ${
              split ? "bg-light-surface-container text-light-on-surface" : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
            }`}
          >
            <Ms name="splitscreen_right" className="text-[16px]" />
          </button>
        </div>
      </div>

      {/* Terminal viewport */}
      <div className="flex-1 p-gutter-lg flex flex-col gap-gutter-md min-h-0">
        {/* Quick CLI launcher strip */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm shrink-0">
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <span className="font-label text-label-sm text-light-on-surface-variant">Quick run:</span>
            {quickRuns.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => runCommand(q.cmd)}
                title={q.cmd}
                className="px-gutter-sm py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary font-mono text-mono-sm text-light-on-surface transition-colors"
              >
                {q.label}
              </button>
            ))}
          </div>
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
            pid {activeTab?.pid ?? "—"} · {shellInfo.shellName} {shellInfo.shellVersion.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? ""}
          </span>
        </div>

        {tabs.length === 0 ? (
          <div className="flex-1 rounded-lg bg-light-surface-container-lowest border border-dashed border-light-outline-variant flex flex-col items-center justify-center gap-2 text-light-on-surface-variant min-h-[320px]">
            <Ms name="terminal" className="text-[26px] text-light-outline" />
            <p className="font-body text-body-sm">No terminals open.</p>
            <button
              type="button"
              onClick={() => launchTerminal({ kind: "shell", cwd: directory || undefined })}
              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg"
            >
              <Ms name="add" className="text-[16px]" /> New terminal
            </button>
          </div>
        ) : (
          <div
            className={`flex-1 min-h-0 ${
              split && secondTab && activeTab ? "grid grid-cols-2 gap-gutter-md" : "flex flex-col"
            }`}
            style={{ minHeight: 420 }}
          >
            {tabs.map((t) => {
              const show = t.id === activeTab?.id || (split && Boolean(secondTab) && t.id === secondTab?.id);
              return (
                <div
                  key={t.id}
                  style={{ display: show ? "flex" : "none" }}
                  className="min-h-0 min-w-0 h-full rounded-lg bg-light-inverse-surface text-light-inverse-on-surface border border-light-outline-variant p-gutter-lg flex-col overflow-hidden"
                >
                  <TerminalInstance tab={t} visible={show} />
                  {t.id === activeTab?.id && (
                    <div className="pt-gutter-sm mt-gutter-sm border-t border-dark-outline-variant flex items-center gap-gutter-sm font-mono text-mono-sm shrink-0">
                      <span className="text-dark-secondary shrink-0">$</span>
                      <input
                        id="shell-cmd-input"
                        type="text"
                        value={promptText}
                        onChange={(e) => setPromptText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            submitPrompt();
                          }
                        }}
                        placeholder="Type a command (e.g. git diff --stat) and press Enter..."
                        aria-label="Shell command input"
                        className="flex-1 bg-transparent border-0 p-0 font-mono text-mono-sm text-light-inverse-on-surface placeholder:text-light-outline focus:outline-none focus:ring-0"
                      />
                      <button
                        type="button"
                        onClick={submitPrompt}
                        className="px-gutter-sm py-0.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container transition-colors"
                      >
                        Run
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
