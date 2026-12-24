"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { Markdown } from "./Markdown";
import { ToolCallCard } from "./MessageBubble";
import { duration } from "./ContextPanel";
import { formatTokens, truncate } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderId } from "@/shared/types";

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
    if (initial.length) {
      setSelections(initial);
    } else if (compare.slots.length) {
      setSelections(compare.slots.map((s) => ({ providerId: s.providerId, model: s.model })));
    } else {
      setSelections(
        providers
          .filter((p) => p.installed)
          .map((p) => ({ providerId: p.id, model: p.models?.[0]?.id ?? "" })),
      );
    }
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
    <div className="modal-backdrop" onClick={() => closeCompare()}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <Icon name="compare" size={17} />
          <div className="modal-title">Compare agents · same prompt, side by side</div>
          {isRunning && (
            <button className="btn btn-sm btn-danger" onClick={() => useApp.getState().stopActiveRun()}>
              <Icon name="stop" size={11} /> Stop all
            </button>
          )}
          <button className="icon-btn" onClick={() => closeCompare()} title="Close">
            <Icon name="close" size={16} />
          </button>
        </div>

        {!started ? (
          <>
            <div className="modal-body">
              <div className="form-row">
                <label className="form-label">Prompt sent identically to each selected agent</label>
                <textarea className="textarea" style={{ minHeight: 90 }} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Ask the same question to compare how different agents respond…" />
              </div>
              <div className="form-label" style={{ marginTop: 14 }}>
                Agents to compare ({selections.length} selected)
              </div>
              <div className="option-grid" style={{ marginTop: 6 }}>
                {providers.map((p) => {
                  const sel = selections.find((s) => s.providerId === p.id);
                  const disabled = !p.installed || !p.capabilities.compare;
                  return (
                    <button
                      key={p.id}
                      className={`option-card ${sel ? "selected" : ""} ${disabled ? "disabled" : ""}`}
                      disabled={disabled}
                      onClick={() => !disabled && toggle(p.id, p.models?.[0]?.id ?? "")}
                      title={!p.installed ? "Not installed" : !p.capabilities.compare ? "Not supported" : p.tagline}
                    >
                      <ProviderGlyph provider={p} size="sm" />
                      <span className="option-name">{p.name}</span>
                      {sel && <Icon name="check" size={13} style={{ marginLeft: "auto" }} />}
                    </button>
                  );
                })}
              </div>
              {installed.length === 0 && (
                <div className="limitation" style={{ marginTop: 12 }}>
                  No agent CLIs are detected yet. Install at least two providers or configure their paths in the Providers dashboard.
                </div>
              )}
              <div className="form-hint" style={{ marginTop: 10 }}>
                Each agent runs natively with its own model and permissions. The comparison is read-only — it does not create conversations or share context between agents.
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => closeCompare()}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!prompt.trim() || selections.length < 1}
                onClick={() => launchCompare(prompt.trim(), selections)}
              >
                <Icon name="compare" size={13} />
                Run comparison ({selections.length})
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ padding: "9px 17px", borderBottom: "1px solid var(--border)", fontSize: 12, color: "var(--text-1)", lineHeight: 1.5, flexShrink: 0 }}>
              <span className="pill violet" style={{ marginRight: 8 }}>Prompt</span>
              {truncate(compare.prompt, 220)}
            </div>
            <div className="modal-body" style={{ padding: 14 }}>
              <div className="compare-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: compare.slots.length > cols ? "minmax(320px, 1fr)" : undefined }}>
                {compare.slots.map((slot, i) => {
                  const p = providers.find((x) => x.id === slot.providerId);
                  const running = slot.status === "running";
                  return (
                    <div className="compare-col" key={`${slot.providerId}-${i}`}>
                      <div className="compare-col-head">
                        {p && <ProviderGlyph provider={p} size="sm" />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 12.5 }}>{p?.name ?? slot.providerId}</div>
                          <div className="tiny muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {slot.model || "provider default model"}
                          </div>
                        </div>
                        {running ? (
                          <span className="pill cyan">
                            <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
                            {slot.startedAt ? duration(slot.startedAt) : "running"}
                          </span>
                        ) : slot.status === "error" ? (
                          <span className="pill red">error</span>
                        ) : (
                          <span className="pill green">done{slot.durationMs ? ` · ${(slot.durationMs / 1000).toFixed(1)}s` : ""}</span>
                        )}
                        {slot.content && (
                          <button
                            className="icon-btn"
                            style={{ width: 24, height: 24 }}
                            title="Copy response"
                            onClick={() => hasBridge() && bridge().clipboard.write(slot.content)}
                          >
                            <Icon name="copy" size={12} />
                          </button>
                        )}
                      </div>
                      <div className="compare-col-body">
                        {slot.reasoning && (
                          <details className="reasoning-box">
                            <summary>Reasoning</summary>
                            {slot.reasoning}
                          </details>
                        )}
                        {slot.toolCalls.length > 0 && (
                          <div style={{ marginBottom: 8 }}>
                            {slot.toolCalls.map((t) => (
                              <ToolCallCard key={t.id} tool={t} />
                            ))}
                          </div>
                        )}
                        {slot.error && (
                          <div className="banner" style={{ marginBottom: 8 }}>
                            <Icon name="alert" size={13} />
                            <span>{slot.error}</span>
                          </div>
                        )}
                        {slot.content ? (
                          <Markdown content={slot.content} />
                        ) : running ? (
                          <div className="flex muted" style={{ gap: 7 }}>
                            <span className="spinner" /> Waiting for {p?.name ?? "agent"}…
                          </div>
                        ) : (
                          <span className="muted">No output</span>
                        )}
                        {slot.tokens && (
                          <div className="tiny muted" style={{ marginTop: 10 }}>
                            {formatTokens((slot.tokens.input ?? 0) + (slot.tokens.output ?? 0))} tokens
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="modal-foot">
              <button
                className="btn"
                onClick={() => {
                  const sel = compare.slots.map((s) => ({ providerId: s.providerId, model: s.model }));
                  launchCompare(compare.prompt, sel);
                }}
                disabled={isRunning}
              >
                <Icon name="refresh" size={12} /> Run again
              </button>
              <button
                className="btn"
                onClick={() => {
                  const text = compare.slots
                    .map((s) => `## ${providers.find((p) => p.id === s.providerId)?.name ?? s.providerId}\n\n${s.content}`)
                    .join("\n\n---\n\n");
                  if (hasBridge()) bridge().clipboard.write(text);
                }}
              >
                <Icon name="copy" size={12} /> Copy comparison
              </button>
              <button className="btn btn-primary" onClick={() => closeCompare()}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
