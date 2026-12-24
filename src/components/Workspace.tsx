"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider, useActiveConversationRunning } from "@/lib/store";
import { Ms, ProviderLogo, StatusBadge } from "./ProviderLogo";
import { MessageBubble } from "./MessageBubble";
import { Composer } from "./Composer";
import { formatTokens, relativeTime, shortPath } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { DiffFile, DiffResult, ProviderId } from "@/shared/types";

const SUGGESTIONS: Record<string, { title: string; desc: string; prompt: string; icon: string }[]> = {
  default: [
    { title: "Explain this codebase", desc: "Map architecture, entry points and key modules", prompt: "Explore this project and give me a concise architecture overview: entry points, main modules, and how data flows through the system.", icon: "account_tree" },
    { title: "Find and fix a bug", desc: "Trace an issue, propose a fix, and verify it", prompt: "Inspect this project for likely bugs or fragile areas. Pick the highest-impact one, explain the root cause, and fix it with tests.", icon: "bug_report" },
    { title: "Review recent changes", desc: "Review the current diff for correctness and risks", prompt: "Review the current uncommitted changes in this repository. Focus on correctness, edge cases, and maintainability. Summarize findings by severity.", icon: "rate_review" },
    { title: "Add a feature", desc: "Plan and implement a new capability end-to-end", prompt: "Help me implement a new feature in this project. First ask clarifying questions if needed, then implement it cleanly with tests and documentation.", icon: "add_task" },
  ],
  claude: [
    { title: "Plan a refactor", desc: "Break a large refactor into safe, testable steps", prompt: "Analyze this codebase and propose a step-by-step refactoring plan for the most duplicated or complex module. Keep each step independently testable.", icon: "architecture" },
    { title: "Write tests", desc: "Generate meaningful tests for core logic", prompt: "Identify the most important untested logic in this project and write focused tests for it, then run them.", icon: "science" },
    { title: "Debug failing behavior", desc: "Reproduce, isolate and fix", prompt: "Investigate the current failing behavior in this project. Reproduce it, identify the root cause, fix it, and verify with tests.", icon: "bug_report" },
    { title: "Review a diff", desc: "Deep code review with actionable comments", prompt: "Review the current git diff. Look for bugs, edge cases, security issues, and style problems. Provide concrete, actionable feedback.", icon: "rate_review" },
  ],
  codex: [
    { title: "Implement a feature", desc: "Write code in the sandbox with approvals", prompt: "Implement the feature described in this project's TODOs (or pick the most valuable missing capability). Explain your plan briefly, then implement it.", icon: "rocket_launch" },
    { title: "Refactor module", desc: "Simplify code and improve structure", prompt: "Refactor the largest file in this project into smaller, well-tested modules while preserving behavior.", icon: "account_tree" },
    { title: "Fix failing tests", desc: "Diagnose and repair test failures", prompt: "Run the test suite, diagnose any failures, and fix them with minimal, targeted changes.", icon: "science" },
    { title: "Add CI checks", desc: "Set up linting, tests and type checks", prompt: "Set up a CI workflow for this project that runs lint, typecheck and tests on every push and pull request.", icon: "rule" },
  ],
};

function buildCliPreview(provider: { id: ProviderId; executable: string; custom?: boolean }, model: string, effort: string, mode: string, approval: string): string {
  const m = model ? ` --model ${model}` : "";
  switch (provider.id) {
    case "opencode":
      return `opencode run --format json${m}${approval === "auto" ? " --auto" : ""} "<prompt>"`;
    case "codex":
      return `codex exec --json${m}${effort ? ` --effort ${effort}` : ""} "<prompt>"`;
    case "antigravity":
      return `agy -p --output-format stream-json${m}${effort ? ` --effort ${effort}` : ""}${mode ? ` --mode ${mode}` : ""}${approval === "auto" ? " --dangerously-skip-permissions" : ""} "<prompt>"`;
    case "claude":
      return `claude -p --output-format stream-json --verbose${m}${approval === "auto" ? " --permission-mode bypassPermissions" : ""} "<prompt>"`;
    case "gemini":
      return `gemini -p --output-format stream-json${m} "<prompt>"`;
    case "aider":
      return `aider --message "<prompt>" --no-auto-commits --yes${m}`;
    case "cursor":
      return `cursor-agent -p --output-format stream-json${m} "<prompt>"`;
    default:
      return `${provider.executable || "custom-cli"}${m} < prompt (stdin)`;
  }
}

function EmptyWorkspace({ provider, onSuggestion, suggestions }: { provider: any; onSuggestion: (p: string) => void; suggestions: { title: string; desc: string; prompt: string; icon: string }[] }) {
  return (
    <div className="flex-1 overflow-y-auto px-gutter-xl py-gutter-xl animate-fade-up">
      <div className="max-w-3xl mx-auto flex flex-col items-center text-center">
        <div
          className="mb-gutter-lg rounded-[18px] p-1"
          style={{ background: "linear-gradient(135deg, rgba(124,92,255,0.18), rgba(34,211,238,0.14))" }}
        >
          <ProviderLogo id={provider.id} name={provider.name} className="w-16 h-16" />
        </div>
        <h2 className="font-headline text-[27px] leading-[33px] tracking-[-0.5px] font-bold text-light-on-surface mb-gutter-sm">
          {provider.installed ? `Work with ${provider.name}` : `${provider.name} is not installed yet`}
        </h2>
        <p className="font-body text-body-md text-light-on-surface-variant max-w-xl mb-gutter-lg leading-relaxed">
          {provider.installed
            ? `${provider.tagline}. MultiAgent drives your locally installed CLI directly — your authentication, configuration and sessions stay native to ${provider.name}.`
            : `MultiAgent integrates with the real ${provider.name} CLI. Install it on your machine or set the executable path in Providers, then refresh detection.`}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-1.5 mb-gutter-lg">
          {provider.version && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container ring-1 ring-inset ring-success/15 font-label text-label-sm">
              {provider.executable?.split("/").pop()} · v{provider.version}
            </span>
          )}
          {Object.entries(provider.capabilities)
            .filter(([, on]) => on)
            .map(([key]) => (
              <span
                key={key}
                className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-light-primary/[0.06] text-light-primary ring-1 ring-inset ring-light-primary/20 font-label text-label-sm"
              >
                {key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
              </span>
            ))}
        </div>
        {provider.installed ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md w-full text-left mt-2">
            {suggestions.map((s) => (
              <button
                key={s.title}
                type="button"
                onClick={() => onSuggestion(s.prompt)}
                className="group flex items-start gap-gutter-md p-gutter-md rounded-[16px] border border-light-outline-variant bg-white/75 hover:border-light-primary/40 hover:bg-white hover:shadow-[0_10px_30px_rgba(76,58,160,0.10)] transition-all text-left"
              >
                <span
                  className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center text-light-primary shrink-0 ring-1 ring-inset ring-light-primary/15 transition-transform group-hover:scale-105"
                  style={{ background: "linear-gradient(135deg, rgba(124,92,255,0.14), rgba(34,211,238,0.10))" }}
                >
                  <Ms name={s.icon} className="text-[19px]" />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="font-title text-title-md text-light-on-surface">{s.title}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant leading-snug">{s.desc}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => useApp.getState().setView("providers")}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg"
          >
            <Ms name="hub" className="text-[16px]" />
            Open provider dashboard
          </button>
        )}
        {provider.limitations?.length > 0 && (
          <p className="mt-gutter-lg font-body text-body-sm text-light-on-surface-variant flex items-center gap-1.5 text-left bg-white/60 backdrop-blur border border-light-outline-variant rounded-[12px] px-gutter-md py-gutter-sm">
            <Ms name="info" className="text-[16px] text-light-on-surface-variant shrink-0" />
            <span>{provider.limitations[0]}</span>
          </p>
        )}
      </div>
    </div>
  );
}

export function Workspace() {
  const provider = useActiveProvider();
  const activeProvider = useApp((s) => s.activeProvider);
  const messages = useApp((s) => s.messages);
  const messagesLoading = useApp((s) => s.messagesLoading);
  const meta = useApp((s) => s.activeConversationMeta);
  const running = useApp((s) => s.running);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const composerModel = useApp((s) => s.composerModel);
  const composerEffort = useApp((s) => s.composerEffort);
  const composerMode = useApp((s) => s.composerMode);
  const composerSandbox = useApp((s) => s.composerSandbox);
  const composerApproval = useApp((s) => s.composerApproval);
  const contextUsage = useApp((s) => s.contextUsage);
  const setComposer = useApp((s) => s.setComposer);
  const sendMessage = useApp((s) => s.sendMessage);
  const newConversation = useApp((s) => s.newConversation);
  const openHandoff = useApp((s) => s.openHandoff);
  const openCompare = useApp((s) => s.openCompare);
  const workspaceTab = useApp((s) => s.workspaceTab);
  const setWorkspaceTab = useApp((s) => s.setWorkspaceTab);
  const selectedEditFile = useApp((s) => s.selectedEditFile);
  const setSelectedEditFile = useApp((s) => s.setSelectedEditFile);
  const pushToast = useApp((s) => s.pushToast);
  const isRunning = useActiveConversationRunning();

  const scrollRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const [stick, setStick] = useState(true);
  const [customModel, setCustomModel] = useState(false);
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [originalContent, setOriginalContent] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [agentsMd, setAgentsMd] = useState(false);
  const [savedNonce, setSavedNonce] = useState(0);

  const project = projects.find((p) => p.id === activeProjectId);
  const directory = project?.directory || meta?.projectPath || "";
  const providerRunning = running.some((r) => r.providerId === activeProvider);
  const suggestions = SUGGESTIONS[activeProvider] ?? SUGGESTIONS.default;

  useEffect(() => {
    setCustomModel(false);
    setWorkspaceTab("chat");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider]);

  useEffect(() => {
    if (!provider) return;
    if (!composerModel && provider.models?.length) setComposer({ model: provider.models[0].id });
  }, [provider, composerModel, setComposer]);

  useEffect(() => {
    if (stick && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, stick, isRunning]);

  const refreshDiff = useCallback(async () => {
    if (!directory || !hasBridge()) {
      setDiff(null);
      return;
    }
    setDiffLoading(true);
    try {
      const res = await bridge().projects.diff(directory);
      setDiff(res);
    } catch {
      setDiff(null);
    } finally {
      setDiffLoading(false);
    }
  }, [directory]);

  useEffect(() => {
    refreshDiff();
  }, [refreshDiff, workspaceTab, savedNonce]);

  // Refresh after a run finishes
  const runningCount = running.length;
  useEffect(() => {
    const t = setTimeout(() => refreshDiff(), 800);
    return () => clearTimeout(t);
  }, [runningCount, refreshDiff]);

  useEffect(() => {
    if (!directory || !hasBridge()) {
      setAgentsMd(false);
      return;
    }
    bridge()
      .files.exists({ projectDir: directory, path: "AGENTS.md" })
      .then((ok) => setAgentsMd(Boolean(ok)))
      .catch(() => setAgentsMd(false));
  }, [directory]);

  // Pick a file to edit
  useEffect(() => {
    if (!diff?.files?.length) return;
    if (!selectedEditFile || !diff.files.some((f) => f.path === selectedEditFile)) {
      setSelectedEditFile(diff.files[0].path);
    }
  }, [diff, selectedEditFile, setSelectedEditFile]);

  const editFilePath = selectedEditFile && diff?.files?.some((f) => f.path === selectedEditFile) ? selectedEditFile : diff?.files?.[0]?.path ?? null;

  useEffect(() => {
    if (workspaceTab !== "edit" || !editFilePath || !directory || !hasBridge()) return;
    let alive = true;
    setEditLoading(true);
    bridge()
      .files.read({ projectDir: directory, path: editFilePath })
      .then((res) => {
        if (!alive) return;
        setEditContent(res.content ?? "");
        setOriginalContent(res.content ?? "");
      })
      .finally(() => alive && setEditLoading(false));
    return () => {
      alive = false;
    };
  }, [workspaceTab, editFilePath, directory, savedNonce]);

  const dirty = editContent !== originalContent;

  const saveFile = async () => {
    if (!editFilePath || !directory || !hasBridge() || saving) return;
    setSaving(true);
    try {
      const res = await bridge().files.write({ projectDir: directory, path: editFilePath, content: editContent });
      if (res.ok) {
        setOriginalContent(editContent);
        pushToast(`Saved ${editFilePath}`, "success");
        setSavedNonce((n) => n + 1);
      } else {
        pushToast(res.error ?? "Failed to save file", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  const discardFile = async () => {
    if (!editFilePath || !directory || !hasBridge()) return;
    const res = await bridge().files.read({ projectDir: directory, path: editFilePath });
    setEditContent(res.content ?? "");
    setOriginalContent(res.content ?? "");
    pushToast("Changes discarded", "info");
  };

  const readonlyReason = useMemo(() => {
    if (!provider) return null;
    if (meta && meta.source === "imported" && (!meta.resumable || !provider.capabilities.resume)) {
      return "This historical conversation is read-only — this provider does not expose session resume through its CLI.";
    }
    return null;
  }, [meta, provider]);

  const lastAssistantId = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant")?.id, [messages]);
  const streamingMessageId = isRunning ? lastAssistantId : null;

  const latestTokens = useMemo(() => [...messages].reverse().find((m) => m.tokens && (m.tokens.input || m.tokens.output))?.tokens, [messages]);
  const contextTotal = contextUsage ? contextUsage.input + contextUsage.output : latestTokens ? (latestTokens.input ?? 0) + (latestTokens.output ?? 0) : 0;
  const contextPct = Math.min(100, Math.round((contextTotal / 200_000) * 100));
  const cliPreview = provider ? buildCliPreview(provider, composerModel, composerEffort, composerMode, composerApproval) : "";
  const modelValue = customModel ? "__custom" : composerModel;
  const knownModels = provider?.models ?? [];
  const showChangesCard = Boolean(diff?.files?.length) && !isRunning;

  if (!provider) {
    return (
      <main className="flex-1 flex items-center justify-center bg-light-surface">
        <Ms name="progress_activity" className="text-[24px] text-light-primary animate-spin" />
      </main>
    );
  }

  const changesCard = showChangesCard && diff ? (
    <div className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden mt-1">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <Ms name="difference" className="text-[16px] text-light-primary" />
          <span className="font-mono text-mono-sm text-light-on-surface truncate">{diff.files[0].path}</span>
          {diff.files.length > 1 && <span className="font-label text-label-sm text-light-on-surface-variant">+{diff.files.length - 1} more</span>}
          <span className="px-1.5 py-0.5 rounded bg-diff-add-bg text-diff-add-text font-mono text-mono-sm tabular-nums">+{diff.additions}</span>
          <span className="px-1.5 py-0.5 rounded bg-diff-del-bg text-diff-del-text font-mono text-mono-sm tabular-nums">-{diff.deletions}</span>
        </div>
        <div className="flex items-center gap-gutter-xs">
          <button
            type="button"
            onClick={() => setWorkspaceTab("diff")}
            className="px-gutter-sm py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors"
          >
            View full diff
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceTab("edit");
              setSelectedEditFile(diff.files[0].path);
            }}
            className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm transition-colors"
          >
            Edit file
          </button>
        </div>
      </div>
      <div className="font-mono text-mono-sm overflow-x-auto max-h-44 overflow-y-auto">
        {diff.files[0].lines.slice(0, 14).map((l, i) => (
          <div
            key={i}
            className={`flex px-gutter-md py-0.5 ${
              l.type === "add" ? "bg-diff-add-bg text-diff-add-text" : l.type === "del" ? "bg-diff-del-bg text-diff-del-text" : l.type === "hunk" ? "bg-light-surface-container text-light-outline" : "bg-light-surface-container-lowest text-light-outline"
            }`}
          >
            <span className="w-10 shrink-0 select-none tabular-nums">{l.type === "add" ? "+" : l.type === "del" ? "-" : l.newNo ?? l.oldNo ?? ""}</span>
            <span className="whitespace-pre">{l.type === "hunk" ? l.text : l.text}</span>
          </div>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-transparent">
      {/* Session header + view switcher */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md px-gutter-xl py-gutter-md bg-white/70 backdrop-blur-xl border-b border-light-outline-variant shrink-0">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-gutter-sm flex-wrap">
            <h1 className="font-headline text-headline-md text-light-on-surface truncate max-w-[560px]">{meta ? meta.title : `New ${provider.name} session`}</h1>
            <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
              <span>{provider.executable?.split("/").pop() || provider.id}{provider.version ? ` · v${provider.version}` : ""}</span>
            </span>
            {meta?.source === "imported" && (
              <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                <Ms name="history" className="text-[13px]" />
                Imported history
              </span>
            )}
            {providerRunning && (
              <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-light-primary-container text-white font-label text-label-sm">
                <Ms name="progress_activity" className="text-[13px] animate-spin" />
                Running
              </span>
            )}
          </div>
          <div className="flex items-center gap-gutter-sm flex-wrap text-light-on-surface-variant">
            <span className="font-mono text-mono-sm flex items-center gap-1 min-w-0">
              <Ms name="terminal" className="text-[15px] text-light-outline" />
              <span className="truncate max-w-[640px]">{cliPreview}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <div role="tablist" aria-label="Workspace view mode" className="inline-flex items-center gap-1 p-1 rounded-md bg-light-surface-container-low border border-light-outline-variant">
            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === "chat"}
              onClick={() => setWorkspaceTab("chat")}
              title="Live Chat"
              className={`inline-flex items-center justify-center w-8 h-8 rounded transition-colors ${
                workspaceTab === "chat" ? "bg-light-surface-container-lowest text-light-primary border border-light-outline-variant shadow-sm" : "text-light-on-surface-variant hover:text-light-on-surface border border-transparent"
              }`}
            >
              <Ms name="forum" className="text-[18px]" />
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === "diff"}
              onClick={() => {
                setWorkspaceTab("diff");
                refreshDiff();
              }}
              title={`Code Diff${diff?.files?.length ? ` (${diff.files.length} files)` : ""}`}
              className={`relative inline-flex items-center justify-center w-8 h-8 rounded transition-colors ${
                workspaceTab === "diff" ? "bg-light-surface-container-lowest text-light-primary border border-light-outline-variant shadow-sm" : "text-light-on-surface-variant hover:text-light-on-surface border border-transparent"
              }`}
            >
              <Ms name="difference" className="text-[18px]" />
              {Boolean(diff?.files?.length) && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-light-primary" aria-hidden="true" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceTab === "edit"}
              onClick={() => setWorkspaceTab("edit")}
              title="Edit Code"
              className={`inline-flex items-center justify-center w-8 h-8 rounded transition-colors ${
                workspaceTab === "edit" ? "bg-light-surface-container-lowest text-light-primary border border-light-outline-variant shadow-sm" : "text-light-on-surface-variant hover:text-light-on-surface border border-transparent"
              }`}
            >
              <Ms name="code" className="text-[18px]" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => newConversation()}
            title="New session (⌘N)"
            className="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors"
          >
            <Ms name="add" className="text-[18px]" />
          </button>
        </div>
      </div>

      {/* Provider feature strip */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-xl py-gutter-sm bg-white/50 backdrop-blur-xl border-b border-light-outline-variant shrink-0">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {provider.capabilities.modelSelection ? (
            <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant">
              <Ms name="neurology" className="text-[15px] text-light-primary" />
              <span className="sr-only">Model</span>
              {knownModels.length > 0 ? (
                <select
                  value={modelValue}
                  onChange={(e) => {
                    if (e.target.value === "__custom") {
                      setCustomModel(true);
                      const v = window.prompt("Model identifier", composerModel || "") || composerModel;
                      if (v) setComposer({ model: v });
                    } else {
                      setCustomModel(false);
                      setComposer({ model: e.target.value });
                    }
                  }}
                  className="relay-select border-0 bg-transparent p-0 font-label text-label-sm text-light-on-surface focus:outline-none max-w-[220px]"
                >
                  {knownModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                  {composerModel && !knownModels.some((m) => m.id === composerModel) && <option value={composerModel}>{composerModel}</option>}
                  <option value="__custom">Custom model…</option>
                </select>
              ) : (
                <input
                  value={composerModel}
                  onChange={(e) => setComposer({ model: e.target.value })}
                  placeholder="model (provider default)"
                  className="border-0 bg-transparent p-0 font-label text-label-sm text-light-on-surface focus:outline-none w-[170px]"
                />
              )}
            </label>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
              <Ms name="neurology" className="text-[15px] text-light-outline" />
              Provider default model
            </span>
          )}

          {provider.id === "antigravity" ? (
            <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant">
              <Ms name="shield" className="text-[15px] text-light-secondary" />
              <span className="sr-only">Mode</span>
              <select
                value={composerMode}
                onChange={(e) => setComposer({ mode: e.target.value })}
                className="relay-select border-0 bg-transparent p-0 font-label text-label-sm text-light-on-surface focus:outline-none"
              >
                <option value="">Mode: default</option>
                <option value="plan">Mode: plan</option>
                <option value="accept-edits">Mode: accept edits</option>
                <option value="auto">Mode: auto</option>
              </select>
            </label>
          ) : provider.capabilities.approvals ? (
            <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant">
              <Ms name="shield" className="text-[15px] text-light-secondary" />
              <span className="sr-only">Approval mode</span>
              <select
                value={composerApproval}
                onChange={(e) => setComposer({ approval: e.target.value })}
                className="relay-select border-0 bg-transparent p-0 font-label text-label-sm text-light-on-surface focus:outline-none"
              >
                <option value="default">Approvals: native</option>
                <option value="auto">Approvals: auto-approve</option>
              </select>
            </label>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
              <Ms name="shield" className="text-[15px] text-light-secondary" />
              Approvals: provider default
            </span>
          )}

          {provider.capabilities.reasoningEffort && provider.efforts?.length > 0 && provider.id !== "antigravity" && (
            <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant">
              <Ms name="psychology" className="text-[15px] text-light-tertiary" />
              <select
                value={composerEffort}
                onChange={(e) => setComposer({ effort: e.target.value })}
                className="relay-select border-0 bg-transparent p-0 font-label text-label-sm text-light-on-surface focus:outline-none"
              >
                <option value="">Effort: default</option>
                {provider.efforts.map((e) => (
                  <option key={e} value={e}>
                    Effort: {e}
                  </option>
                ))}
              </select>
            </label>
          )}

          {provider.capabilities.sandbox && (
            <button
              type="button"
              onClick={() => setComposer({ sandbox: !composerSandbox })}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-label text-label-sm transition-colors ${
                composerSandbox
                  ? "border-light-primary bg-light-primary-container text-white"
                  : "border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:text-light-on-surface"
              }`}
              title="Toggle provider sandbox flag"
            >
              <Ms name="enhanced_encryption" className="text-[15px]" />
              Sandbox {composerSandbox ? "on" : "off"}
            </button>
          )}

          <button
            type="button"
            onClick={() => useApp.getState().setView(agentsMd || project?.instructions ? "workspace" : "projects")}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-mono text-mono-sm text-light-on-surface-variant hover:text-light-on-surface transition-colors"
            title={agentsMd ? "AGENTS.md found in the project directory" : project?.instructions ? "Project instructions are configured" : "No AGENTS.md in this project — click to configure project instructions"}
          >
            <Ms name="description" className={`text-[15px] ${agentsMd || project?.instructions ? "text-success" : "text-light-outline"}`} />
            <span>AGENTS.md</span>
          </button>

          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant" title={`MCP servers are configured natively by ${provider.name}`}>
            <Ms name="hub" className="text-[15px] text-light-primary" />
            <span>MCP: {provider.executable?.split("/").pop() || provider.name} native</span>
          </span>

          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant" title={`Skills are loaded natively by ${provider.name}`}>
            <Ms name="bolt" className="text-[15px] text-light-secondary" />
            <span>Skills: native</span>
          </span>

          <button
            type="button"
            onClick={() => {
              if (isRunning) return;
              const prompt = useApp.getState().messages.filter((m) => m.role === "user").slice(-1)[0]?.content || "";
              openCompare(prompt || "");
            }}
            disabled={!provider.installed || isRunning}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface disabled:opacity-40 transition-colors"
            title="Compare agents on the same prompt"
          >
            <Ms name="compare_arrows" className="text-[15px]" />
            Compare
          </button>
          <button
            type="button"
            onClick={() => openHandoff()}
            disabled={isRunning}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface disabled:opacity-40 transition-colors"
            title="Handoff this conversation to another agent with explicit context"
          >
            <Ms name="swap_horiz" className="text-[15px]" />
            Handoff
          </button>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
            Context {formatTokens(contextTotal)} / ~200k{contextPct > 0 ? ` · ${contextPct}%` : ""}
          </span>
        </div>
      </div>

      {/* Imported / read-only banner */}
      {meta && meta.source === "imported" && (
        <div className="px-gutter-xl pt-gutter-sm shrink-0">
          <div className="max-w-4xl mx-auto flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-md bg-light-secondary-container/60 border border-light-secondary/20 text-light-on-secondary-container font-body text-body-sm">
            <Ms name="history" className="text-[17px]" />
            <span className="flex-1">
              Imported from <strong>{provider.name}</strong> history · {meta.messageCount} messages · updated {relativeTime(meta.updatedAt)}
              {meta.resumable && provider.capabilities.resume
                ? ". Send a message to continue natively in the same CLI session."
                : ". Read-only — this provider does not support resuming sessions."}
            </span>
          </div>
        </div>
      )}

      {/* CHAT PANEL */}
      {workspaceTab === "chat" && (
        <>
          {messages.length === 0 && !meta ? (
            <EmptyWorkspace
              provider={provider}
              suggestions={suggestions}
              onSuggestion={(prompt) => {
                useApp.getState().setComposer({ model: composerModel || provider.models?.[0]?.id || "" });
                sendMessage(prompt);
              }}
            />
          ) : (
            <div
              id="chat-messages-container"
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 90);
              }}
              className="flex-1 overflow-y-auto px-gutter-xl py-gutter-xl flex flex-col gap-gutter-xl max-w-4xl w-full mx-auto"
            >
              {messagesLoading && (
                <div className="flex items-center justify-center gap-2 py-8 text-light-on-surface-variant font-body text-body-sm">
                  <Ms name="progress_activity" className="text-[18px] animate-spin" /> Loading conversation history…
                </div>
              )}
              {!messagesLoading && messages.length === 0 && meta && (
                <div className="rounded-md border border-dashed border-light-outline-variant p-8 text-center font-body text-body-sm text-light-on-surface-variant">
                  No readable messages were found in this conversation.
                </div>
              )}
              {messages.map((m, idx) => {
                const isLastAssistant = m.id === lastAssistantId;
                return (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    provider={provider}
                    streaming={streamingMessageId === m.id && isRunning}
                    changesCard={isLastAssistant && idx === messages.length - 1 ? changesCard : undefined}
                  />
                );
              })}
              {!isRunning && messages.length > 0 && (
                <div className="flex items-center justify-center gap-gutter-sm pt-1">
                  <button
                    type="button"
                    onClick={() => openHandoff()}
                    className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors"
                  >
                    <Ms name="swap_horiz" className="text-[15px]" />
                    Continue with another agent
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prompt = messages.filter((m) => m.role === "user").slice(-1)[0]?.content || "";
                      openCompare(prompt);
                    }}
                    className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors"
                  >
                    <Ms name="compare_arrows" className="text-[15px]" />
                    Compare with another agent
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* DIFF PANEL */}
      {workspaceTab === "diff" && (
        <section className="flex-1 flex flex-col min-h-0 overflow-y-auto px-gutter-xl py-gutter-lg gap-gutter-lg max-w-5xl w-full mx-auto">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">Changed files ({diff?.files?.length ?? 0})</h2>
              <span className="px-gutter-sm py-0.5 rounded-full bg-diff-add-bg text-diff-add-text font-mono text-mono-sm tabular-nums">+{diff?.additions ?? 0}</span>
              <span className="px-gutter-sm py-0.5 rounded-full bg-diff-del-bg text-diff-del-text font-mono text-mono-sm tabular-nums">-{diff?.deletions ?? 0}</span>
              {diffLoading && <Ms name="progress_activity" className="text-[16px] text-light-primary animate-spin" />}
            </div>
            <div className="flex items-center gap-gutter-sm">
              <button
                type="button"
                onClick={() => refreshDiff()}
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-lg transition-colors"
              >
                <Ms name="refresh" className="text-[16px]" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab("edit");
                  if (diff?.files?.[0]) setSelectedEditFile(diff.files[0].path);
                }}
                disabled={!diff?.files?.length}
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-lg transition-colors"
              >
                <Ms name="edit" className="text-[16px]" />
                <span>Edit in workspace</span>
              </button>
            </div>
          </div>

          {!directory ? (
            <div className="rounded-md border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
              <Ms name="folder_open" className="text-[28px] text-light-outline" />
              <p className="font-body text-body-md text-light-on-surface-variant">No project selected. Pick a project to view its working-tree diff.</p>
              <button type="button" onClick={() => useApp.getState().setView("projects")} className="px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container">
                Choose project
              </button>
            </div>
          ) : diff && !diff.isRepo ? (
            <div className="rounded-md border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
              <Ms name="account_tree" className="text-[28px] text-light-outline" />
              <p className="font-body text-body-md text-light-on-surface-variant">{shortPath(directory)} is not a git repository, so there is no diff to show.</p>
            </div>
          ) : !diff || diff.files.length === 0 ? (
            <div className="rounded-md border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
              <Ms name="check_circle" className="text-[28px] text-success" />
              <p className="font-body text-body-md text-light-on-surface">No uncommitted changes in {shortPath(directory)}.</p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Run a prompt in Chat — changes the agent makes will appear here as a reviewable diff.</p>
            </div>
          ) : (
            diff.files.map((f) => (
              <div key={f.path} className="shrink-0 rounded-md border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden">
                <div className="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-mono-sm text-light-on-surface truncate">{f.path}</span>
                    {f.untracked && <span className="px-1.5 py-0.5 rounded bg-success-container text-on-success-container font-label text-[10px]">new</span>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-mono-sm text-light-outline tabular-nums">+{f.additions} -{f.deletions}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEditFile(f.path);
                        setWorkspaceTab("edit");
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                    >
                      <Ms name="edit" className="text-[13px]" />
                      Edit
                    </button>
                  </div>
                </div>
                <div className="font-mono text-mono-sm overflow-x-auto">
                  {f.binary ? (
                    <div className="px-gutter-md py-3 text-light-outline">Binary file — not shown.</div>
                  ) : (
                    f.lines.map((l, i) => (
                      <div
                        key={i}
                        className={`flex px-gutter-md py-0.5 ${
                          l.type === "add"
                            ? "bg-diff-add-bg text-diff-add-text"
                            : l.type === "del"
                              ? "bg-diff-del-bg text-diff-del-text"
                              : l.type === "hunk"
                                ? "bg-light-surface-container text-light-outline"
                                : "text-light-on-surface-variant"
                        }`}
                      >
                        <span className="w-10 shrink-0 select-none tabular-nums text-light-outline">
                          {l.type === "add" ? "+" : l.type === "del" ? "-" : l.newNo ?? l.oldNo ?? ""}
                        </span>
                        <span className="whitespace-pre">{l.type === "hunk" ? l.text : l.text || " "}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* EDIT PANEL */}
      {workspaceTab === "edit" && (
        <section className="flex-1 flex flex-col min-h-0 px-gutter-xl py-gutter-lg gap-gutter-md max-w-5xl w-full mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <Ms name="edit_note" className="text-[18px] text-light-primary" />
              {diff?.files?.length ? (
                <select
                  value={editFilePath ?? ""}
                  onChange={(e) => setSelectedEditFile(e.target.value)}
                  className="relay-select border border-light-outline-variant rounded bg-light-surface-container-lowest px-2 py-1 font-mono text-mono-md text-light-on-surface focus:border-light-primary focus:outline-none max-w-[420px]"
                  aria-label="File to edit"
                >
                  {diff.files.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.path}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-mono text-mono-md text-light-on-surface-variant">No changed files</span>
              )}
              {dirty && <span className="px-gutter-sm py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">Unsaved edits</span>}
            </div>
            <div className="flex items-center gap-gutter-sm">
              <button
                type="button"
                onClick={discardFile}
                disabled={!dirty || saving}
                className="px-gutter-md py-gutter-xs rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface disabled:opacity-40 font-label text-label-lg transition-colors"
              >
                Discard
              </button>
              <button
                type="button"
                id="btn-save-code"
                onClick={saveFile}
                disabled={!dirty || saving || editLoading}
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-xs rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-lg transition-colors"
              >
                <Ms name={saving ? "progress_activity" : "save"} className={`text-[16px] ${saving ? "animate-spin" : ""}`} />
                <span>Save changes</span>
              </button>
            </div>
          </div>

          {!directory || !diff?.files?.length ? (
            <div className="flex-1 rounded-md border border-dashed border-light-outline-variant flex flex-col items-center justify-center gap-2 p-10 text-center">
              <Ms name="code" className="text-[28px] text-light-outline" />
              <p className="font-body text-body-md text-light-on-surface-variant">
                {!directory ? "Select a project to edit its files." : "There are no modified files to edit yet."}
              </p>
              <button
                type="button"
                onClick={() => (directory ? refreshDiff() : useApp.getState().setView("projects"))}
                className="px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg"
              >
                {directory ? "Refresh diff" : "Choose project"}
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col rounded-md border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden min-h-80">
              <div className="px-gutter-md py-gutter-xs bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-2">
                <span className="font-mono text-mono-sm text-light-outline">
                  UTF-8 · {editContent.split("\n").length} lines{editLoading ? " · loading…" : ""}
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant">Edits sync directly to your local worktree</span>
              </div>
              <textarea
                ref={editRef}
                id="code-editor-textarea"
                spellCheck={false}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    saveFile();
                  }
                }}
                aria-label={`Edit ${editFilePath ?? "file"}`}
                className="flex-1 w-full p-gutter-lg border-0 bg-light-surface-container-lowest font-mono text-mono-md text-light-on-surface focus:outline-none resize-none leading-[1.55]"
                placeholder={editLoading ? "Loading file…" : ""}
              />
            </div>
          )}
        </section>
      )}

      {/* Composer */}
      <Composer provider={provider} disabledReason={readonlyReason} onSend={(text, files) => sendMessage(text, files)} />
    </section>
  );
}
