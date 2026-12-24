"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveConversationRunning } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { basename, formatTokens } from "@/lib/format";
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
  const messages = useApp((s) => s.messages);
  const contextUsage = useApp((s) => s.contextUsage);
  const composerModel = useApp((s) => s.composerModel);
  const composerEffort = useApp((s) => s.composerEffort);
  const composerMode = useApp((s) => s.composerMode);
  const composerSandbox = useApp((s) => s.composerSandbox);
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

  const quota = useMemo(() => {
    const latest = [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens;
    const total = contextUsage ? contextUsage.input + contextUsage.output : latest ? (latest.input ?? 0) + (latest.output ?? 0) : 0;
    return `Context ${formatTokens(total)} / ~200k`;
  }, [messages, contextUsage]);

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

  const selectCls =
    "relay-select rounded-md bg-transparent border border-transparent hover:bg-light-surface-container-low px-1.5 py-0.5 font-label text-label-sm text-light-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/40 max-w-[190px]";
  const toolBtn =
    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-label text-label-sm text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors disabled:opacity-40";

  return (
    <footer className="px-gutter-xl py-gutter-sm border-t border-light-outline-variant bg-white/75 backdrop-blur-xl shrink-0">
      <div className="max-w-3xl mx-auto">
        <div className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 flex flex-col gap-1 focus-within:border-light-primary focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.08)] transition-all">
          {disabledReason && (
            <div className="rounded-md bg-warning-container/70 text-on-warning-container px-2 py-1 font-body text-[11.5px] leading-snug">{disabledReason}</div>
          )}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-0.5">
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
            aria-label="Prompt active CLI agent"
            spellCheck={false}
            className="w-full border-0 bg-transparent p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none resize-none"
          />

          {/* Bottom toolbar: model selection first */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-light-outline-variant">
            <div className="flex flex-wrap items-center gap-0.5 relative">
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
                    {!knownModel && <option value={composerModel}>{composerModel || "Provider default model"}</option>}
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
                    className="rounded-md bg-transparent border border-transparent hover:bg-light-surface-container-low px-1.5 py-0.5 font-label text-label-sm text-light-on-surface focus:outline-none focus:bg-light-surface-container-low w-[150px]"
                  />
                )
              ) : (
                <span className="px-1.5 py-0.5 font-label text-label-sm text-light-on-surface-variant">Default model</span>
              )}

              {provider?.id === "antigravity" ? (
                <select aria-label="Mode" title="Execution mode" value={composerMode} onChange={(e) => setComposer({ mode: e.target.value })} className={selectCls} style={{ maxWidth: 140 }}>
                  <option value="">Mode: default</option>
                  <option value="plan">Mode: plan</option>
                  <option value="accept-edits">Mode: accept edits</option>
                  <option value="auto">Mode: auto</option>
                </select>
              ) : provider?.capabilities.approvals ? (
                <select aria-label="Approvals" title="Approval mode" value={composerApproval} onChange={(e) => setComposer({ approval: e.target.value })} className={selectCls} style={{ maxWidth: 160 }}>
                  <option value="default">Approvals: native</option>
                  <option value="auto">Approvals: auto-approve</option>
                </select>
              ) : null}

              {provider?.capabilities.reasoningEffort && provider.efforts?.length > 0 && provider.id !== "antigravity" && (
                <select aria-label="Reasoning effort" title="Reasoning effort" value={composerEffort} onChange={(e) => setComposer({ effort: e.target.value })} className={selectCls} style={{ maxWidth: 120 }}>
                  <option value="">Effort: default</option>
                  {provider.efforts.map((e) => (
                    <option key={e} value={e}>
                      Effort: {e}
                    </option>
                  ))}
                </select>
              )}

              {provider?.capabilities.sandbox && (
                <button
                  type="button"
                  title={`Sandbox ${composerSandbox ? "on" : "off"} (provider-native flag)`}
                  onClick={() => setComposer({ sandbox: !composerSandbox })}
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors ${
                    composerSandbox ? "bg-light-primary/10 text-light-primary" : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                  }`}
                >
                  <Ms name="shield" className="text-[15px]" />
                </button>
              )}

              <button type="button" onClick={attach} disabled={!provider?.installed} className={toolBtn} title="Attach files to the prompt">
                <Ms name="attach_file" className="text-[15px]" />
                <span>@file</span>
              </button>

              <div className="relative">
                <button type="button" onClick={() => setSkillOpen((v) => !v)} disabled={!provider?.installed} className={toolBtn} title="Insert a prompt template">
                  <Ms name="bolt" className="text-[15px]" />
                  <span>/skill</span>
                </button>
                {skillOpen && (
                  <div className="absolute bottom-8 left-0 z-40 w-72 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay p-1">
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

              <button
                type="button"
                onClick={() => openCompare(text.trim())}
                disabled={!provider?.installed || isRunning}
                className="inline-flex items-center justify-center w-7 h-7 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors disabled:opacity-40"
                title="Compare agents on the same prompt"
              >
                <Ms name="compare_arrows" className="text-[15px]" />
              </button>
              <button
                type="button"
                onClick={() => openHandoff()}
                disabled={isRunning}
                className="inline-flex items-center justify-center w-7 h-7 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors disabled:opacity-40"
                title="Handoff this conversation to another agent"
              >
                <Ms name="swap_horiz" className="text-[15px]" />
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline font-label text-label-sm text-light-on-surface-variant tabular-nums">{quota}</span>
              {isRunning ? (
                <button
                  type="button"
                  onClick={() => useApp.getState().stopActiveRun()}
                  title="Stop (Esc)"
                  aria-label="Stop running agent"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-light-error text-light-on-error hover:opacity-90 transition-opacity"
                >
                  <Ms name="stop" className="text-[16px]" />
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-run-prompt"
                  onClick={handleSend}
                  disabled={!canSend}
                  title="Send prompt (Enter)"
                  aria-label="Send prompt"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-light-primary text-light-on-primary disabled:opacity-40 transition-opacity"
                >
                  <Ms name="arrow_upward" className="text-[16px]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
