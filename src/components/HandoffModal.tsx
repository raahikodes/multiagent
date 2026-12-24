"use client";

import { useApp } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { truncate } from "@/lib/format";

export function HandoffModal() {
  const handoff = useApp((s) => s.handoff);
  const providers = useApp((s) => s.providers);
  const messages = useApp((s) => s.messages);
  const closeHandoff = useApp((s) => s.closeHandoff);
  const setHandoffTarget = useApp((s) => s.setHandoffTarget);
  const setHandoffInstruction = useApp((s) => s.setHandoffInstruction);
  const runHandoff = useApp((s) => s.runHandoff);
  const activeProvider = useApp((s) => s.activeProvider);

  if (!handoff.open) return null;
  const source = providers.find((p) => p.id === handoff.sourceProvider);
  const targets = providers.filter((p) => p.id !== "custom" || p.installed);
  const target = providers.find((p) => p.id === handoff.targetProvider);
  const transcriptCount = messages.filter((m) => m.role === "user" || m.role === "assistant").length;

  return (
    <div className="modal-backdrop" onClick={() => closeHandoff()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <Icon name="handoff" size={17} />
          <div className="modal-title">Continue with another agent</div>
          <button className="icon-btn" onClick={() => closeHandoff()}>
            <Icon name="close" size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="banner info" style={{ marginBottom: 14 }}>
            <Icon name="sparkle" size={14} />
            <span>
              Cross-agent handoff passes the conversation context explicitly. Agents do not share session memory — this builds a handoff prompt from your recent messages.
            </span>
          </div>

          <div className="form-row">
            <label className="form-label">From</label>
            <div className="flex" style={{ padding: "7px 10px", border: "1px solid var(--border)", borderRadius: 9, background: "rgba(255,255,255,.025)" }}>
              {source && <ProviderGlyph provider={source} size="sm" />}
              <span style={{ fontWeight: 600, fontSize: 12.5 }}>{source?.name}</span>
              <span className="muted tiny" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                {truncate(handoff.sourceTitle, 60)} · {transcriptCount} messages in context
              </span>
            </div>
          </div>

          <div className="form-row">
            <label className="form-label">Continue with</label>
            <div className="option-grid">
              {targets.map((p) => {
                const disabled = !p.installed || p.id === handoff.sourceProvider;
                const selected = handoff.targetProvider === p.id;
                return (
                  <button
                    key={p.id}
                    className={`option-card ${selected ? "selected" : ""} ${disabled ? "disabled" : ""}`}
                    disabled={disabled}
                    onClick={() => !disabled && setHandoffTarget(p.id)}
                    title={!p.installed ? "Not installed" : p.id === handoff.sourceProvider ? "Already using this agent" : p.tagline}
                  >
                    <ProviderGlyph provider={p} size="sm" />
                    <span className="option-name">{p.name}</span>
                    {selected && <Icon name="check" size={13} style={{ marginLeft: "auto" }} />}
                  </button>
                );
              })}
            </div>
            {target && !target.installed && <div className="form-hint">Select an installed agent to continue.</div>}
          </div>

          <div className="form-row">
            <label className="form-label">Instructions for the next agent (optional)</label>
            <textarea
              className="textarea"
              value={handoff.instruction}
              onChange={(e) => setHandoffInstruction(e.target.value)}
              placeholder="e.g. Review the implementation from the previous agent, find gaps, and finish the tests."
            />
            <div className="form-hint">
              The prompt includes the project directory, the last {Math.min(transcriptCount, 24)} messages (trimmed), and your instructions above. A new live session starts on the target agent.
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={() => closeHandoff()}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!handoff.targetProvider || !target?.installed} onClick={() => runHandoff()}>
            <Icon name="handoff" size={13} />
            Hand off to {target?.name ?? "agent"}
          </button>
        </div>
      </div>
    </div>
  );
}
