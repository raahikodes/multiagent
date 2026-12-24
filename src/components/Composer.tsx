"use client";

import { useEffect, useRef, useState } from "react";
import { useApp, useActiveConversationRunning } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { basename, formatTokens } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderStatus } from "@/shared/types";

const SKILL_TEMPLATES = [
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
  const historyRef = useRef<string[]>([]);
  const histIndexRef = useRef<number>(-1);
  const focusNonce = useApp((s) => s.composerFocusNonce);
  const activeProvider = useApp((s) => s.activeProvider);
  const messages = useApp((s) => s.messages);
  const contextUsage = useApp((s) => s.contextUsage);
  const composerModel = useApp((s) => s.composerModel);
  const composerMode = useApp((s) => s.composerMode);
  const composerApproval = useApp((s) => s.composerApproval);
  const setComposer = useApp((s) => s.setComposer);
  const isRunning = useActiveConversationRunning();

  useEffect(() => {
    if (ref.current) {
      ref.current.style.height = "auto";
      ref.current.style.height = Math.min(200, Math.max(48, ref.current.scrollHeight)) + "px";
    }
  }, [text]);

  useEffect(() => {
    ref.current?.focus();
  }, [focusNonce, activeProvider]);

  const canSend = text.trim().length > 0 && !isRunning && !disabledReason;
  const models = provider?.models ?? [];
  const knownModel = models.some((m) => m.id === composerModel);

  const latest = [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens;
  const total = contextUsage ? contextUsage.input + contextUsage.output : latest ? (latest.input ?? 0) + (latest.output ?? 0) : 0;

  const handleSend = () => {
    if (!canSend) return;
    const value = text.trim();
    onSend(value, files);
    const hist = historyRef.current;
    if (hist[hist.length - 1] !== value) hist.push(value);
    if (hist.length > 60) hist.shift();
    histIndexRef.current = -1;
    setText("");
    setFiles([]);
    setSkillOpen(false);
  };

  const prevPrompt = () => {
    const hist = historyRef.current;
    if (!hist.length) return;
    const idx = histIndexRef.current < 0 ? hist.length - 1 : Math.max(0, histIndexRef.current - 1);
    histIndexRef.current = idx;
    setText(hist[idx] ?? "");
  };

  const nextPrompt = () => {
    const hist = historyRef.current;
    if (histIndexRef.current < 0) return;
    const idx = histIndexRef.current + 1;
    if (idx >= hist.length) {
      histIndexRef.current = -1;
      setText("");
    } else {
      histIndexRef.current = idx;
      setText(hist[idx] ?? "");
    }
  };

  const attach = async () => {
    if (!hasBridge()) return;
    const picked = await bridge().dialog.pickFiles();
    if (picked?.length) setFiles((f) => [...new Set([...f, ...picked])]);
  };

  const selectCls =
    "rounded bg-transparent border border-transparent hover:bg-light-surface-container-low px-gutter-xs py-0.5 font-label text-label-sm text-light-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary max-w-[190px]";
  const toolBtn =
    "inline-flex items-center gap-1 px-gutter-xs py-0.5 rounded text-label-sm font-label text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors disabled:opacity-40";

  return (
    <footer className="px-gutter-xl py-gutter-md border-t border-light-outline-variant bg-light-surface-container-lowest shrink-0">
      <div className="max-w-3xl mx-auto">
        <div className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-gutter-sm flex flex-col gap-gutter-xs focus-within:border-light-primary transition-colors">
          {disabledReason && (
            <div className="rounded bg-warning-container/70 text-on-warning-container px-2 py-1 font-body text-[11.5px] leading-snug">{disabledReason}</div>
          )}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {files.map((f) => (
                <span key={f} title={f} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface max-w-[220px]">
                  <Ms name="attach_file" className="text-[13px] text-light-on-surface-variant" />
                  <span className="truncate">{basename(f)}</span>
                  <button type="button" onClick={() => setFiles((prev) => prev.filter((x) => x !== f))} className="text-light-on-surface-variant hover:text-light-on-surface" aria-label="Remove attachment">
                    <Ms name="close" className="text-[12px]" />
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
                  : `Ask ${provider?.name ?? "agent"} to edit files, explain a diff, or run tests... (@file, /skill)`
            }
            aria-label="Prompt input"
            spellCheck={false}
            className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-0 resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant">
            <div className="flex flex-wrap items-center gap-gutter-xs">
              {provider?.capabilities.modelSelection ? (
                models.length > 0 ? (
                  <select
                    aria-label="Model"
                    title="Model"
                    value={composerModel}
                    onChange={(e) => {
                      if (e.target.value === "__custom") {
                        const v = window.prompt("Model identifier", composerModel || "") || "";
                        if (v) setComposer({ model: v });
                      } else setComposer({ model: e.target.value });
                    }}
                    className={selectCls}
                  >
                    {!knownModel && <option value={composerModel}>{composerModel || "Provider default"}</option>}
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom">Custom model…</option>
                  </select>
                ) : (
                  <input
                    aria-label="Model"
                    title="Model"
                    value={composerModel}
                    onChange={(e) => setComposer({ model: e.target.value })}
                    placeholder="model (provider default)"
                    className="rounded bg-transparent border border-transparent hover:bg-light-surface-container-low px-gutter-xs py-0.5 font-label text-label-sm text-light-on-surface focus:outline-none focus:bg-light-surface-container-low w-[150px]"
                  />
                )
              ) : (
                <span className="px-gutter-xs py-0.5 font-label text-label-sm text-light-on-surface-variant">Default model</span>
              )}

              {provider?.id === "antigravity" ? (
                <select aria-label="Mode" title="Execution mode" value={composerMode} onChange={(e) => setComposer({ mode: e.target.value })} className={selectCls} style={{ maxWidth: 150 }}>
                  <option value="">Mode: default</option>
                  <option value="plan">Mode: plan</option>
                  <option value="accept-edits">Mode: accept edits</option>
                  <option value="auto">Mode: auto</option>
                </select>
              ) : (
                <select aria-label="Approvals" title="Approval mode" value={composerApproval} onChange={(e) => setComposer({ approval: e.target.value })} className={selectCls} style={{ maxWidth: 160 }}>
                  <option value="default">{provider?.capabilities.approvals ? "Approvals: native" : "Approvals: provider default"}</option>
                  {provider?.capabilities.approvals && <option value="auto">Approvals: auto-approve</option>}
                </select>
              )}

              <button type="button" onClick={attach} disabled={!provider?.installed} className={toolBtn} title="Attach files">
                <Ms name="attach_file" className="text-[14px]" />
                <span>@file</span>
              </button>

              <div className="relative">
                <button type="button" onClick={() => setSkillOpen((v) => !v)} disabled={!provider?.installed} className={toolBtn} title="Prompt templates">
                  <Ms name="bolt" className="text-[14px]" />
                  <span>/skill</span>
                </button>
                {skillOpen && (
                  <div className="absolute bottom-7 left-0 z-40 w-72 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-1">
                    {SKILL_TEMPLATES.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        className="w-full text-left px-2 py-1.5 rounded-md hover:bg-light-surface-container-low"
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

              <button type="button" title="Previous prompt" aria-label="Previous prompt" onClick={prevPrompt} className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors">
                <Ms name="turn_left" className="text-[15px]" />
              </button>
              <button type="button" title="Next prompt" aria-label="Next prompt" onClick={nextPrompt} className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors">
                <Ms name="turn_right" className="text-[15px]" />
              </button>
            </div>

            <div className="flex items-center gap-gutter-sm">
              <span className="hidden sm:inline font-label text-label-sm text-light-on-surface-variant tabular-nums">Context {formatTokens(total)} / ~200k</span>
              {isRunning ? (
                <button
                  type="button"
                  onClick={() => useApp.getState().stopActiveRun()}
                  title="Stop (Esc)"
                  aria-label="Stop running agent"
                  className="inline-flex items-center justify-center w-7 h-7 rounded bg-light-error text-light-on-error hover:opacity-90 transition-opacity"
                >
                  <Ms name="stop" className="text-[15px]" />
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-run-prompt"
                  onClick={handleSend}
                  disabled={!canSend}
                  title="Send prompt"
                  aria-label="Send prompt"
                  className="inline-flex items-center justify-center w-7 h-7 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 transition-colors"
                >
                  <Ms name="arrow_upward" className="text-[15px]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
