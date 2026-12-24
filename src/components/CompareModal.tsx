"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { Markdown } from "./Markdown";
import { ToolTimeline } from "./MessageBubble";
import { formatTokens, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderId } from "@/shared/types";

function duration(startedAt: number): string {
  const s = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

interface Selection {
  providerId: ProviderId;
  model: string;
}

export function CompareModal() {
  const compare = useApp((s) => s.compare);
  const providers = useApp((s) => s.providers);
  const closeCompare = useApp((s) => s.closeCompare);
  const launchCompare = useApp((s) => s.launchCompare);
  const isRunning = compare.slots.some((s) => s.status === "running");

  const [prompt, setPrompt] = useState(compare.prompt);
  const [selections, setSelections] = useState<Selection[]>([]);
  const started = useMemo(() => compare.slots.some((s) => s.status !== "queued"), [compare.slots]);

  useEffect(() => {
    if (!compare.open) return;
    setPrompt(compare.prompt);
    const initial = compare.slots.filter((s) => s.status === "queued").map((s) => ({ providerId: s.providerId, model: s.model }));
    if (initial.length) setSelections(initial);
    else if (compare.slots.length) setSelections(compare.slots.map((s) => ({ providerId: s.providerId, model: s.model })));
    else setSelections(providers.filter((p) => p.installed).map((p) => ({ providerId: p.id, model: p.models?.[0]?.id ?? "" })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare.open]);

  const [, setTick] = useState(0);
  useEffect(() => {
    if (!isRunning) return;
    const t = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [isRunning]);

  if (!compare.open) return null;

  const toggle = (p: ProviderId, model: string) => {
    setSelections((prev) => {
      const exists = prev.find((s) => s.providerId === p);
      if (exists) return prev.filter((s) => s.providerId !== p);
      return [...prev, { providerId: p, model }];
    });
  };

  const installed = providers.filter((p) => p.installed);
  const cols = Math.min(Math.max(1, compare.slots.length || selections.length), 3);

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-light-inverse-surface/35 p-gutter-lg pt-[6vh] animate-fade-up" onClick={() => closeCompare()}>
      <div
        className="w-full max-w-[1240px] h-[78vh] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-gutter-lg py-gutter-md border-b border-light-outline-variant shrink-0">
          <Ms name="compare_arrows" className="text-[20px] text-light-primary" />
          <div className="font-headline text-headline-md text-light-on-surface flex-1">Compare agents · same prompt, side by side</div>
          {isRunning && (
            <button type="button" onClick={() => useApp.getState().stopActiveRun()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90">
              <Ms name="stop" className="text-[15px]" /> Stop all
            </button>
          )}
          <button type="button" onClick={() => closeCompare()} title="Close" className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container">
            <Ms name="close" className="text-[18px]" />
          </button>
        </div>

        {!started ? (
          <>
            <div className="flex-1 overflow-y-auto p-gutter-lg">
              <label className="block mb-gutter-lg">
                <span className="block font-label text-label-lg text-light-on-surface mb-1">Prompt sent identically to each selected agent</span>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask the same question to compare how different agents respond…"
                  className="w-full min-h-[96px] px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-md text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary resize-y"
                />
              </label>
              <div className="font-label text-label-lg text-light-on-surface mb-2">Agents to compare ({selections.length} selected)</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {providers.map((p) => {
                  const sel = selections.find((s) => s.providerId === p.id);
                  const disabled = !p.installed || !p.capabilities.compare;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => !disabled && toggle(p.id, p.models?.[0]?.id ?? "")}
                      title={!p.installed ? "Not installed" : !p.capabilities.compare ? "Not supported" : p.tagline}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-left transition-colors disabled:opacity-40 ${
                        sel ? "border-light-primary bg-light-secondary-container/50 text-light-on-surface" : "border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-outline hover:text-light-on-surface"
                      }`}
                    >
                      <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />
                      <span className="flex-1 font-label text-label-lg truncate">{p.name}</span>
                      {sel && <Ms name="check" className="text-[16px] text-light-primary" />}
                    </button>
                  );
                })}
              </div>
              <p className="mt-gutter-md font-body text-body-sm text-light-on-surface-variant">
                Each agent runs natively with its own model and permissions. The comparison is read-only — it does not create conversations or share context between agents.
              </p>
              {installed.length === 0 && (
                <div className="mt-gutter-md rounded-md bg-warning-container text-on-warning-container px-gutter-md py-gutter-sm font-body text-body-sm">
                  No agent CLIs are detected yet. Install providers or configure executable paths in the Providers dashboard.
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-gutter-lg py-gutter-md border-t border-light-outline-variant shrink-0">
              <button type="button" onClick={() => closeCompare()} className="px-gutter-md py-gutter-sm rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-lg">
                Cancel
              </button>
              <button
                type="button"
                disabled={!prompt.trim() || selections.length < 1}
                onClick={() => launchCompare(prompt.trim(), selections)}
                className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-lg"
              >
                <Ms name="compare_arrows" className="text-[17px]" />
                Run comparison ({selections.length})
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="px-gutter-lg py-gutter-sm border-b border-light-outline-variant shrink-0 font-body text-body-sm text-light-on-surface">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm mr-2">Prompt</span>
              {truncate(compare.prompt, 260)}
            </div>
            <div className="flex-1 overflow-y-auto p-gutter-md">
              <div className="grid gap-gutter-md" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                {compare.slots.map((slot, i) => {
                  const p = providers.find((x) => x.id === slot.providerId);
                  const running = slot.status === "running";
                  return (
                    <div key={`${slot.providerId}-${i}`} className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest flex flex-col min-h-[320px] overflow-hidden">
                      <div className="flex items-center gap-2 px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-low shrink-0">
                        {p && <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />}
                        <div className="flex-1 min-w-0">
                          <div className="font-title text-title-md text-light-on-surface truncate">{p?.name ?? slot.providerId}</div>
                          <div className="font-mono text-[11px] text-light-on-surface-variant truncate">{slot.model || "provider default model"}</div>
                        </div>
                        {running ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
                            <Ms name="progress_activity" className="text-[13px] animate-spin" />
                            {slot.startedAt ? duration(slot.startedAt) : "running"}
                          </span>
                        ) : slot.status === "error" ? (
                          <span className="px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm">error</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                            done{slot.durationMs ? ` · ${(slot.durationMs / 1000).toFixed(1)}s` : ""}
                          </span>
                        )}
                        {slot.content && (
                          <button
                            type="button"
                            title="Copy response"
                            onClick={() => hasBridge() && bridge().clipboard.write(slot.content)}
                            className="text-light-on-surface-variant hover:text-light-on-surface"
                          >
                            <Ms name="content_copy" className="text-[15px]" />
                          </button>
                        )}
                      </div>
                      <div className="p-gutter-md overflow-y-auto flex-1 min-h-0">
                        {slot.reasoning && (
                          <details className="mb-gutter-sm pl-3 border-l-2 border-light-primary-container">
                            <summary className="cursor-pointer font-label text-label-sm text-light-on-surface-variant">Reasoning</summary>
                            <div className="mt-1 font-body text-body-sm text-light-on-surface-variant whitespace-pre-wrap max-h-48 overflow-y-auto">{slot.reasoning}</div>
                          </details>
                        )}
                        {slot.toolCalls.length > 0 && (
                          <div className="mb-gutter-sm">
                            <ToolTimeline message={{ id: "compare", role: "assistant", content: "", createdAt: 0, toolCalls: slot.toolCalls }} />
                          </div>
                        )}
                        {slot.error && (
                          <div className="mb-gutter-sm rounded bg-light-error-container text-light-on-error-container px-3 py-2 font-body text-body-sm flex gap-1.5">
                            <Ms name="error" className="text-[16px]" />
                            <span>{slot.error}</span>
                          </div>
                        )}
                        {slot.content ? (
                          <Markdown content={slot.content} />
                        ) : running ? (
                          <div className="flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant">
                            <Ms name="progress_activity" className="text-[16px] text-light-primary animate-spin" /> Waiting for {p?.name ?? "agent"}…
                          </div>
                        ) : (
                          <span className="font-body text-body-sm text-light-on-surface-variant">No output</span>
                        )}
                        {slot.tokens && (
                          <div className="mt-gutter-md font-mono text-[11px] text-light-outline">{formatTokens((slot.tokens.input ?? 0) + (slot.tokens.output ?? 0))} tokens</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-gutter-lg py-gutter-md border-t border-light-outline-variant shrink-0">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => launchCompare(compare.prompt, compare.slots.map((s) => ({ providerId: s.providerId, model: s.model })))}
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-40 font-label text-label-lg"
              >
                <Ms name="refresh" className="text-[16px]" /> Run again
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = compare.slots.map((s) => `## ${providers.find((p) => p.id === s.providerId)?.name ?? s.providerId}\n\n${s.content}`).join("\n\n---\n\n");
                  if (hasBridge()) bridge().clipboard.write(text);
                }}
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-lg"
              >
                <Ms name="content_copy" className="text-[16px]" /> Copy comparison
              </button>
              <button type="button" onClick={() => closeCompare()} className="px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg">
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
