"use client";

import { useApp } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { truncate } from "@/lib/format";

export function HandoffModal() {
  const handoff = useApp((s) => s.handoff);
  const providers = useApp((s) => s.providers);
  const messages = useApp((s) => s.messages);
  const closeHandoff = useApp((s) => s.closeHandoff);
  const setHandoffTarget = useApp((s) => s.setHandoffTarget);
  const setHandoffInstruction = useApp((s) => s.setHandoffInstruction);
  const runHandoff = useApp((s) => s.runHandoff);

  if (!handoff.open) return null;
  const source = providers.find((p) => p.id === handoff.sourceProvider);
  const targets = providers;
  const target = providers.find((p) => p.id === handoff.targetProvider);
  const transcriptCount = messages.filter((m) => m.role === "user" || m.role === "assistant").length;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-light-inverse-surface/35 p-gutter-lg animate-fade-up" onClick={() => closeHandoff()}>
      <div className="w-full max-w-[640px] max-h-[86vh] rounded-lg border border-light-outline-variant bg-light-surface-container-lowest shadow-overlay flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-gutter-lg py-gutter-md border-b border-light-outline-variant">
          <Ms name="swap_horiz" className="text-[20px] text-light-primary" />
          <div className="font-headline text-headline-md text-light-on-surface flex-1">Continue with another agent</div>
          <button type="button" onClick={() => closeHandoff()} className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container">
            <Ms name="close" className="text-[18px]" />
          </button>
        </div>
        <div className="p-gutter-lg overflow-y-auto flex-1">
          <div className="flex items-start gap-2 rounded-md bg-light-secondary-container/60 border border-light-secondary/20 text-light-on-secondary-container px-gutter-md py-gutter-sm font-body text-body-sm mb-gutter-lg">
            <Ms name="bolt" className="text-[17px]" />
            <span>Cross-agent handoff passes context explicitly. Agents do not share session memory — MultiAgent builds a handoff prompt from your recent messages.</span>
          </div>

          <div className="mb-gutter-lg">
            <label className="block font-label text-label-lg text-light-on-surface mb-1">From</label>
            <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-light-outline-variant bg-light-surface-container-low">
              {source && <ProviderLogo id={source.id} name={source.name} className="w-4 h-4" />}
              <span className="font-title text-title-md text-light-on-surface">{source?.name}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant truncate flex-1">
                {truncate(handoff.sourceTitle, 60)} · {transcriptCount} messages in context
              </span>
            </div>
          </div>

          <div className="mb-gutter-lg">
            <label className="block font-label text-label-lg text-light-on-surface mb-1">Continue with</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {targets.map((p) => {
                const disabled = !p.installed || p.id === handoff.sourceProvider;
                const selected = handoff.targetProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => !disabled && setHandoffTarget(p.id)}
                    title={!p.installed ? "Not installed" : p.id === handoff.sourceProvider ? "Already using this agent" : p.tagline}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left transition-colors disabled:opacity-40 ${
                      selected ? "border-light-primary bg-light-secondary-container/50 text-light-on-surface" : "border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-outline hover:text-light-on-surface"
                    }`}
                  >
                    <ProviderLogo id={p.id} name={p.name} className="w-4 h-4" />
                    <span className="flex-1 font-label text-label-lg truncate">{p.name}</span>
                    {selected && <Ms name="check" className="text-[16px] text-light-primary" />}
                  </button>
                );
              })}
            </div>
            {!target && <p className="mt-2 font-body text-body-sm text-light-on-surface-variant">Select an installed agent to continue.</p>}
          </div>

          <div>
            <label className="block font-label text-label-lg text-light-on-surface mb-1">Instructions for the next agent (optional)</label>
            <textarea
              value={handoff.instruction}
              onChange={(e) => setHandoffInstruction(e.target.value)}
              placeholder="e.g. Review the implementation from the previous agent, find gaps, and finish the tests."
              className="w-full min-h-[88px] px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-md text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary resize-y"
            />
            <p className="mt-1.5 font-body text-body-sm text-light-on-surface-variant">
              The prompt includes the project directory, the last {Math.min(transcriptCount, 24)} messages (trimmed), and your instructions above. A new live session starts on the target agent.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 px-gutter-lg py-gutter-md border-t border-light-outline-variant">
          <button type="button" onClick={() => closeHandoff()} className="px-gutter-md py-gutter-sm rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-lg">
            Cancel
          </button>
          <button
            type="button"
            disabled={!handoff.targetProvider || !target?.installed}
            onClick={() => runHandoff()}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-lg"
          >
            <Ms name="swap_horiz" className="text-[17px]" />
            Hand off to {target?.name ?? "agent"}
          </button>
        </div>
      </div>
    </div>
  );
}
