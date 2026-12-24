"use client";

import { useState } from "react";
import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";

export function AddCliModal() {
  const open = useApp((s) => s.addCliOpen);
  const setOpen = useApp((s) => s.setAddCliOpen);
  const addCustomProvider = useApp((s) => s.addCustomProvider);
  const providers = useApp((s) => s.providers);
  const [name, setName] = useState("");
  const [executable, setExecutable] = useState("");
  const [historyPath, setHistoryPath] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const submit = async () => {
    if (!name.trim() || !executable.trim() || busy) return;
    setBusy(true);
    const status = await addCustomProvider({ name: name.trim(), executable: executable.trim(), historyPath: historyPath.trim() || undefined });
    setBusy(false);
    if (status) {
      setName("");
      setExecutable("");
      setHistoryPath("");
    }
  };

  return (
    <div id="add-cli-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-light-inverse-surface/40 p-gutter-lg animate-fade-up" role="dialog" aria-modal="true" aria-labelledby="add-cli-modal-title" onClick={() => setOpen(false)}>
      <div className="w-full max-w-md rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-xl flex flex-col gap-gutter-lg shadow-overlay" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div>
            <h2 id="add-cli-modal-title" className="font-headline text-headline-md text-light-on-surface">
              Add CLI Provider
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
              Register any local agent CLI. It becomes a tab in the left rail and can be prompted from MultiAgent.
            </p>
          </div>
          <button
            type="button"
            id="btn-close-add-cli"
            aria-label="Close modal"
            onClick={() => setOpen(false)}
            className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <Ms name="close" className="text-[18px]" />
          </button>
        </div>

        <div className="flex flex-col gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-lg text-light-on-surface">Provider display name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Goose ACP or Cursor Agent"
              className="w-full px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-lg text-light-on-surface">CLI executable command</span>
            <input
              type="text"
              value={executable}
              onChange={(e) => setExecutable(e.target.value)}
              placeholder="e.g. goose or cursor-agent"
              className="w-full px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-mono text-mono-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-lg text-light-on-surface">History log path (optional)</span>
            <input
              type="text"
              value={historyPath}
              onChange={(e) => setHistoryPath(e.target.value)}
              placeholder="e.g. ~/.local/share/goose/sessions"
              className="w-full px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface font-mono text-mono-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:outline-none focus:ring-1 focus:ring-light-primary"
            />
            <span className="font-body text-[11.5px] text-light-on-surface-variant">
              Prompts are sent to custom CLIs on stdin. History import requires a built-in adapter — the path is stored and shown for reference.
            </span>
          </label>
          <div className="rounded border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant">
            Already detected on this machine: <span className="text-light-on-surface font-medium">{providers.filter((p) => p.installed).map((p) => p.name).join(", ") || "none yet"}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-gutter-sm">
          <button
            type="button"
            id="btn-cancel-add-cli"
            onClick={() => setOpen(false)}
            className="px-gutter-md py-gutter-sm rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-lg"
          >
            Cancel
          </button>
          <button
            type="button"
            id="btn-confirm-add-cli"
            onClick={submit}
            disabled={busy || !name.trim() || !executable.trim()}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-lg"
          >
            {busy && <Ms name="progress_activity" className="text-[16px] animate-spin" />}
            Register &amp; sync
          </button>
        </div>
      </div>
    </div>
  );
}
