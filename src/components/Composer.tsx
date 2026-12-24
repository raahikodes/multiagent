"use client";

import { useEffect, useRef, useState } from "react";
import { useApp, useActiveConversationRunning } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { basename } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderStatus } from "@/shared/types";

const SKILL_TEMPLATES: { label: string; hint: string; text: string }[] = [
  { label: "Review diff", hint: "Code review of current changes", text: "Review the current uncommitted changes. Focus on correctness, edge cases, and maintainability, then list concrete fixes." },
  { label: "Fix failing tests", hint: "Diagnose and repair tests", text: "Run the test suite, diagnose any failures, and fix them with minimal targeted changes." },
  { label: "Explain codebase", hint: "Architecture overview", text: "Explore this project and give me a concise architecture overview: entry points, key modules, and how data flows." },
  { label: "Add tests", hint: "Cover untested logic", text: "Identify the most important untested logic in this project and write focused tests for it, then run them." },
];

export function Composer({
  provider,
  disabledReason,
  onSend,
}: {
  provider: ProviderStatus | null;
  disabledReason?: string | null;
  onSend: (text: string, files: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [skillOpen, setSkillOpen] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const focusNonce = useApp((s) => s.composerFocusNonce);
  const activeProvider = useApp((s) => s.activeProvider);
  const openCompare = useApp((s) => s.openCompare);
  const openHandoff = useApp((s) => s.openHandoff);
  const launchTerminal = useApp((s) => s.launchTerminal);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const isRunning = useActiveConversationRunning();

  useEffect(() => {
    if (ref.current) {
      ref.current.style.height = "auto";
      ref.current.style.height = Math.min(200, Math.max(52, ref.current.scrollHeight)) + "px";
    }
  }, [text]);

  useEffect(() => {
    ref.current?.focus();
  }, [focusNonce, activeProvider]);

  const canSend = text.trim().length > 0 && !isRunning && !disabledReason;

  const handleSend = () => {
    if (!canSend) return;
    onSend(text.trim(), files);
    setText("");
    setFiles([]);
    setSkillOpen(false);
  };

  const attach = async () => {
    if (!hasBridge()) return;
    const picked = await bridge().dialog.pickFiles();
    if (picked?.length) setFiles((f) => [...new Set([...f, ...picked])]);
  };

  return (
    <footer className="px-gutter-xl py-gutter-md bg-white/70 backdrop-blur-xl border-t border-light-outline-variant shrink-0">
      <div className="max-w-4xl mx-auto flex flex-col gap-gutter-sm rounded-lg border border-light-outline-variant bg-white/80 p-gutter-md shadow-[0_8px_30px_rgba(56,40,130,0.08)] focus-within:border-light-primary/60 focus-within:shadow-[0_8px_30px_rgba(56,40,130,0.08),0_0_0_3px_rgba(124,92,255,0.10)] transition-all">
        {disabledReason && <div className="font-body text-body-sm text-warning bg-warning-container/60 border border-warning/20 rounded px-2 py-1">{disabledReason}</div>}
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f} title={f} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface max-w-[240px]">
                <Ms name="attach_file" className="text-[13px] text-light-on-surface-variant" />
                <span className="truncate">{basename(f)}</span>
                <button type="button" onClick={() => setFiles((prev) => prev.filter((x) => x !== f))} className="text-light-on-surface-variant hover:text-light-on-surface" aria-label="Remove attachment">
                  <Ms name="close" className="text-[13px]" />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={
            disabledReason
              ? "This conversation is read-only"
              : isRunning
                ? `${provider?.name ?? "Agent"} is running… press Stop or Esc to cancel`
                : `Ask ${provider?.name ?? "the agent"} to edit files, explain a diff, or run tests... (@file, /skill)`
          }
          aria-label="Prompt active CLI agent"
          spellCheck={false}
          className="w-full border-0 bg-transparent p-0 font-body text-body-md text-light-on-surface placeholder:text-light-outline focus:outline-none resize-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant">
          <div className="flex items-center gap-0.5 flex-wrap relative">
            <button
              type="button"
              onClick={attach}
              disabled={!provider?.installed}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm disabled:opacity-40"
              title="Attach files to the prompt"
            >
              <Ms name="attach_file" className="text-[15px]" />
              <span>@file</span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setSkillOpen((v) => !v)}
                disabled={!provider?.installed}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm disabled:opacity-40"
                title="Insert a prompt template"
              >
                <Ms name="bolt" className="text-[15px]" />
                <span>/skill</span>
              </button>
              {skillOpen && (
                <div className="absolute bottom-9 left-0 z-40 w-72 rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-1">
                  {SKILL_TEMPLATES.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-light-surface-container-low"
                      onClick={() => {
                        setText((prev) => (prev.trim() ? `${prev.trim()}\n\n${s.text}` : s.text));
                        setSkillOpen(false);
                        setTimeout(() => ref.current?.focus(), 20);
                      }}
                    >
                      <div className="font-label text-label-lg text-light-on-surface">{s.label}</div>
                      <div className="font-body text-body-sm text-light-on-surface-variant">{s.hint}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => launchTerminal({ kind: "shell", cwd: useApp.getState().projects.find((p) => p.id === activeProjectId)?.directory })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm"
              title="Open a shell terminal in the active project"
            >
              <Ms name="terminal" className="text-[15px]" />
              <span>Run command</span>
            </button>
            <button
              type="button"
              onClick={() => openCompare(text.trim())}
              disabled={!provider?.installed || isRunning}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm disabled:opacity-40"
              title="Ask multiple agents the same prompt and compare responses"
            >
              <Ms name="compare_arrows" className="text-[15px]" />
              <span>Compare</span>
            </button>
            <button
              type="button"
              onClick={() => openHandoff()}
              disabled={isRunning}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm disabled:opacity-40"
              title="Continue this work in another agent with explicit context"
            >
              <Ms name="swap_horiz" className="text-[15px]" />
              <span>Handoff</span>
            </button>
          </div>
          {isRunning ? (
            <button
              type="button"
              onClick={() => useApp.getState().stopActiveRun()}
              className="inline-flex items-center justify-center gap-1 px-gutter-lg py-gutter-xs rounded bg-light-error text-light-on-error hover:opacity-90 transition-colors"
              title="Stop (Esc)"
            >
              <Ms name="stop" className="text-[16px]" />
              <span className="font-label text-label-lg">Stop</span>
            </button>
          ) : (
            <button
              type="button"
              id="btn-run-prompt"
              onClick={handleSend}
              disabled={!canSend}
              className="inline-flex items-center justify-center gap-1 px-gutter-lg py-gutter-xs rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 disabled:hover:bg-light-primary transition-colors"
              title="Run prompt (Enter)"
            >
              <Ms name="arrow_upward" className="text-[16px]" />
              <span className="font-label text-label-lg">Run prompt</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
