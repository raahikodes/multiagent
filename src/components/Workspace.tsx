"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider, useActiveConversationRunning } from "@/lib/store";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { MessageBubble } from "./MessageBubble";
import { Composer } from "./Composer";
import { formatTokens, shortPath } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { DiffLine, DiffResult } from "@/shared/types";

const SUGGESTIONS: { title: string; desc: string; prompt: string; icon: string }[] = [
  { title: "Explain this codebase", desc: "Map the architecture, entry points and key modules", prompt: "Explain the architecture, entry points, and key modules of this codebase.", icon: "account_tree" },
  { title: "Find and fix a bug", desc: "Trace an issue, propose a fix, and verify it", prompt: "Trace the latest failing test or error, propose a fix, and verify it.", icon: "bug_report" },
  { title: "Review recent changes", desc: "Review the current diff for correctness and risks", prompt: "Review my current git diff for correctness, edge cases, and risks.", icon: "rate_review" },
  { title: "Add a feature", desc: "Plan and implement a new capability end-to-end", prompt: "Plan and implement a new feature end-to-end with tests.", icon: "add_task" },
];

function EmptyWorkspace({ provider, onSuggestion }: { provider: any; onSuggestion: (p: string) => void }) {
  return (
    <div className="flex-1 overflow-y-auto px-gutter-xl py-gutter-xl animate-fade-up">
      <div className="flex-1 flex flex-col items-center justify-center max-w-xl w-full mx-auto gap-gutter-lg py-gutter-xl">
        <div className="flex flex-col items-center text-center gap-gutter-xs">
          <div className="w-9 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center shadow-sm mb-1">
            <ProviderLogo id={provider.id} name={provider.name} className="w-5 h-5" />
          </div>
          <h2 className="font-headline text-headline-md text-light-on-surface">
            {provider.installed ? `Start a session with ${provider.name}` : `${provider.name} is not installed yet`}
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant max-w-md text-pretty">
            {provider.installed
              ? "Runs your local CLI directly so authentication, rules, and session history stay native."
              : `Install the ${provider.name} CLI, or set its executable path in Providers, then refresh detection.`}
          </p>
        </div>

        {provider.installed ? (
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.title}
                type="button"
                title={s.desc}
                onClick={() => onSuggestion(s.prompt)}
                className="text-left px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary hover:shadow-[0_6px_18px_rgba(76,58,160,0.08)] transition-all flex items-center gap-gutter-sm"
              >
                <span className="w-6 h-6 rounded-md inline-flex items-center justify-center text-light-primary shrink-0" style={{ background: "linear-gradient(135deg, rgba(124,92,255,0.12), rgba(34,211,238,0.10))" }}>
                  <Ms name={s.icon} className="text-[15px]" />
                </span>
                <span className="font-label text-label-lg text-light-on-surface">{s.title}</span>
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => useApp.getState().setView("providers")}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg"
          >
            <Ms name="hub" className="text-[16px]" />
            Open provider dashboard
          </button>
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
  const setComposer = useApp((s) => s.setComposer);
  const composerModel = useApp((s) => s.composerModel);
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
  const [stick, setStick] = useState(true);
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [originalContent, setOriginalContent] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNonce, setSavedNonce] = useState(0);

  const project = projects.find((p) => p.id === activeProjectId);
  const directory = project?.directory || meta?.projectPath || "";
  const providerRunning = running.some((r) => r.providerId === activeProvider);

  const lastProviderRef = useRef(activeProvider);
  useEffect(() => {
    if (lastProviderRef.current !== activeProvider) {
      lastProviderRef.current = activeProvider;
      setWorkspaceTab("chat");
    }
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
      setDiff(await bridge().projects.diff(directory));
    } catch {
      setDiff(null);
    } finally {
      setDiffLoading(false);
    }
  }, [directory]);

  useEffect(() => {
    refreshDiff();
  }, [refreshDiff, workspaceTab, savedNonce]);

  const runningCount = running.length;
  useEffect(() => {
    const t = setTimeout(() => refreshDiff(), 800);
    return () => clearTimeout(t);
  }, [runningCount, refreshDiff]);

  useEffect(() => {
    if (!selectedEditFile && diff?.files?.length) setSelectedEditFile(diff.files[0].path);
  }, [diff, selectedEditFile, setSelectedEditFile]);

  const lastDirRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastDirRef.current !== null && lastDirRef.current !== directory) setSelectedEditFile(null);
    lastDirRef.current = directory;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directory]);

  const editFilePath = selectedEditFile || diff?.files?.[0]?.path || null;
  const editOptions = useMemo(() => {
    const paths = (diff?.files ?? []).map((f) => f.path);
    if (editFilePath && !paths.includes(editFilePath)) paths.unshift(editFilePath);
    return paths;
  }, [diff, editFilePath]);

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
      } else pushToast(res.error ?? "Failed to save file", "error");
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

  if (!provider) {
    return (
      <section className="flex-1 flex items-center justify-center bg-transparent">
        <Ms name="progress_activity" className="text-[24px] text-light-primary animate-spin" />
      </section>
    );
  }

  const changesCard = diff?.files?.length && !isRunning ? (
    <div className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden mt-1">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-light-surface-container-low border-b border-light-outline-variant">
        <div className="flex items-center gap-2 min-w-0">
          <Ms name="difference" className="text-[15px] text-light-primary" />
          <span className="font-mono text-mono-sm text-light-on-surface truncate">{diff.files[0].path}</span>
          {diff.files.length > 1 && <span className="font-label text-[11px] text-light-on-surface-variant">+{diff.files.length - 1} more</span>}
          <span className="px-1.5 rounded bg-diff-add-bg text-diff-add-text font-mono text-[11px] tabular-nums">+{diff.additions}</span>
          <span className="px-1.5 rounded bg-diff-del-bg text-diff-del-text font-mono text-[11px] tabular-nums">-{diff.deletions}</span>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setWorkspaceTab("diff")} className="px-2 py-0.5 rounded border border-light-outline-variant bg-white text-light-on-surface hover:bg-light-surface-container-low font-label text-[11px]">
            View full diff
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceTab("edit");
              setSelectedEditFile(diff.files[0].path);
            }}
            className="px-2 py-0.5 rounded bg-light-primary text-light-on-primary font-label text-[11px]"
          >
            Edit file
          </button>
        </div>
      </div>
      <div className="font-mono text-mono-sm overflow-x-auto max-h-36 overflow-y-auto">
        {diff.files[0].lines.slice(0, 10).map((l: DiffLine, i: number) => (
          <div key={i} className={`flex gap-3 px-4 py-0.5 ${l.type === "add" ? "bg-diff-add-bg text-diff-add-text" : l.type === "del" ? "bg-diff-del-bg text-diff-del-text" : l.type === "hunk" ? "bg-light-surface-container text-light-outline" : "text-light-on-surface-variant"}`}>
            <span className="w-6 text-right shrink-0 select-none tabular-nums">{l.type === "add" ? "+" : l.type === "del" ? "-" : (l.newNo ?? l.oldNo ?? "")}</span>
            <span className="whitespace-pre">{l.text}</span>
          </div>
        ))}
      </div>
    </div>
  ) : null;

  const viewTabCls = (active: boolean) =>
    `relative inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors duration-state-change ease-state-change ${
      active
        ? "bg-light-surface-container-lowest text-light-primary border border-light-outline-variant shadow-[0_1px_2px_rgba(30,22,85,0.06)]"
        : "text-light-on-surface-variant hover:text-light-on-surface border border-transparent"
    }`;

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-transparent">
      {/* Minimal session header + icon-only view tabs */}
      <div className="px-gutter-xl py-gutter-sm border-b border-light-outline-variant bg-white/70 backdrop-blur-xl flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="font-title text-title-md text-light-on-surface truncate max-w-[520px]" title={meta?.title ?? "New session"}>
            {meta ? meta.title : `New ${provider.name} session`}
          </h1>
          <span className="inline-flex items-center px-2 py-0.5 rounded bg-light-secondary-container text-light-on-secondary-container shrink-0 font-label text-label-sm" title={provider.executable || provider.name}>
            {provider.executable?.split("/").pop() || provider.id}
            {provider.version ? ` · v${provider.version}` : ""}
          </span>
          {meta?.source === "imported" && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container shrink-0 font-label text-label-sm">
              <Ms name="history" className="text-[12px]" />
              Imported
            </span>
          )}
          {providerRunning && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-primary/10 text-light-primary shrink-0 font-label text-label-sm">
              <Ms name="progress_activity" className="text-[12px] animate-spin" />
              Running
            </span>
          )}
        </div>

        <div role="tablist" aria-label="Workspace view" className="inline-flex items-center p-0.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant gap-0.5 shrink-0">
          <button type="button" role="tab" aria-selected={workspaceTab === "chat"} aria-label="Chat" title="Chat" onClick={() => setWorkspaceTab("chat")} className={viewTabCls(workspaceTab === "chat")}>
            <Ms name="chat_bubble" className="text-[15px]" />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === "diff"}
            aria-label="Code Diff"
            title={`Code Diff${diff?.files?.length ? ` (${diff.files.length} files)` : ""}`}
            onClick={() => {
              setWorkspaceTab("diff");
              refreshDiff();
            }}
            className={viewTabCls(workspaceTab === "diff")}
          >
            <Ms name="difference" className="text-[15px]" />
            {Boolean(diff?.files?.length) && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-light-primary" aria-hidden="true" />}
          </button>
          <button type="button" role="tab" aria-selected={workspaceTab === "edit"} aria-label="Code Editor" title="Code Editor" onClick={() => setWorkspaceTab("edit")} className={viewTabCls(workspaceTab === "edit")}>
            <Ms name="code" className="text-[15px]" />
          </button>
        </div>
      </div>

      {/* Imported / read-only banner */}
      {meta && meta.source === "imported" && workspaceTab === "chat" && (
        <div className="px-gutter-xl pt-2 shrink-0">
          <div className="max-w-3xl mx-auto flex items-center gap-2 px-3 py-1.5 rounded-md bg-light-secondary-container/70 border border-light-secondary/15 text-light-on-secondary-container font-body text-[12px] leading-snug">
            <Ms name="history" className="text-[15px] shrink-0" />
            <span className="flex-1">
              Imported from <strong>{provider.name}</strong> history · {meta.messageCount} messages
              {meta.resumable && provider.capabilities.resume
                ? " — send a message to continue natively in the same CLI session."
                : " — read-only; this provider does not support resuming sessions."}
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
              className="flex-1 overflow-y-auto px-gutter-xl py-gutter-xl flex flex-col gap-gutter-xl max-w-3xl w-full mx-auto"
            >
              {messagesLoading && (
                <div className="flex items-center justify-center gap-2 py-8 text-light-on-surface-variant font-body text-body-sm">
                  <Ms name="progress_activity" className="text-[18px] animate-spin" /> Loading conversation history…
                </div>
              )}
              {!messagesLoading && messages.length === 0 && meta && (
                <div className="rounded-lg border border-dashed border-light-outline-variant p-8 text-center font-body text-body-sm text-light-on-surface-variant">No readable messages were found in this conversation.</div>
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
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openHandoff()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors"
                  >
                    <Ms name="swap_horiz" className="text-[14px]" />
                    Continue with another agent
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prompt = messages.filter((m) => m.role === "user").slice(-1)[0]?.content || "";
                      openCompare(prompt);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors"
                  >
                    <Ms name="compare_arrows" className="text-[14px]" />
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
        <section className="flex-1 flex flex-col min-h-0 overflow-y-auto px-gutter-xl py-gutter-xl gap-gutter-lg">
          <div className="max-w-3xl w-full mx-auto flex flex-col gap-gutter-md">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-title text-title-md text-light-on-surface">Working tree diff</h2>
                <span className="px-1.5 py-0.5 rounded bg-diff-add-bg text-diff-add-text font-mono text-[11px] tabular-nums">+{diff?.additions ?? 0}</span>
                <span className="px-1.5 py-0.5 rounded bg-diff-del-bg text-diff-del-text font-mono text-[11px] tabular-nums">-{diff?.deletions ?? 0}</span>
                {diffLoading && <Ms name="progress_activity" className="text-[15px] text-light-primary animate-spin" />}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-mono-sm text-light-on-surface-variant mr-1">
                  {diff?.files?.length ?? 0} file{(diff?.files?.length ?? 0) === 1 ? "" : "s"} changed
                </span>
                <button
                  type="button"
                  onClick={() => refreshDiff()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                >
                  <Ms name="refresh" className="text-[14px]" />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceTab("edit");
                    if (diff?.files?.[0]) setSelectedEditFile(diff.files[0].path);
                  }}
                  disabled={!diff?.files?.length}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-sm"
                >
                  <Ms name="edit" className="text-[14px]" />
                  Edit
                </button>
              </div>
            </div>

            {!directory ? (
              <div className="rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
                <Ms name="folder_open" className="text-[26px] text-light-outline" />
                <p className="font-body text-body-sm text-light-on-surface-variant">No project selected. Pick a project to view its working-tree diff.</p>
                <button type="button" onClick={() => useApp.getState().setView("projects")} className="px-gutter-md py-1.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg">
                  Choose project
                </button>
              </div>
            ) : diff && !diff.isRepo ? (
              <div className="rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
                <Ms name="account_tree" className="text-[26px] text-light-outline" />
                <p className="font-body text-body-sm text-light-on-surface-variant">{shortPath(directory)} is not a git repository, so there is no diff to show.</p>
              </div>
            ) : !diff || diff.files.length === 0 ? (
              <div className="rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center gap-2">
                <Ms name="check_circle" className="text-[26px] text-success" />
                <p className="font-body text-body-md text-light-on-surface">No uncommitted changes in {shortPath(directory)}.</p>
                <p className="font-body text-body-sm text-light-on-surface-variant">Run a prompt in Chat — changes the agent makes will show up here as a reviewable diff.</p>
              </div>
            ) : (
              diff.files.map((f) => (
                <div key={f.path} className="shrink-0 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2 bg-light-surface-container-low border-b border-light-outline-variant">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-mono-sm text-light-on-surface truncate">{f.path}</span>
                      {f.untracked && <span className="px-1.5 py-0.5 rounded bg-success-container text-on-success-container font-label text-[10px]">new</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-mono-sm text-diff-add-text tabular-nums">+{f.additions}</span>
                      <span className="font-mono text-mono-sm text-diff-del-text tabular-nums">-{f.deletions}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEditFile(f.path);
                          setWorkspaceTab("edit");
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant bg-white text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                      >
                        <Ms name="edit" className="text-[13px]" />
                        Edit
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-mono-sm overflow-x-auto">
                    {f.binary ? (
                      <div className="px-4 py-3 text-light-outline">Binary file — not shown.</div>
                    ) : (
                      f.lines.map((l, i) => (
                        <div
                          key={i}
                          className={`flex gap-gutter-lg px-4 py-1 ${
                            l.type === "add"
                              ? "bg-diff-add-bg text-diff-add-text"
                              : l.type === "del"
                                ? "bg-diff-del-bg text-diff-del-text"
                                : l.type === "hunk"
                                  ? "bg-light-surface-container text-light-outline"
                                  : "text-light-on-surface-variant"
                          }`}
                        >
                          <span className="w-6 text-right shrink-0 select-none tabular-nums">{l.type === "add" ? "+" : l.type === "del" ? "-" : (l.newNo ?? l.oldNo ?? "")}</span>
                          <span className="whitespace-pre">{l.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* EDIT PANEL */}
      {workspaceTab === "edit" && (
        <section className="flex-1 flex flex-col min-h-0 overflow-y-auto px-gutter-xl py-gutter-xl">
          <div className="max-w-3xl w-full mx-auto flex flex-col gap-gutter-md flex-1 min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-gutter-sm min-w-0">
                <Ms name="edit_note" className="text-[17px] text-light-primary" />
                {editOptions.length > 0 ? (
                  <select
                    value={editFilePath ?? ""}
                    onChange={(e) => setSelectedEditFile(e.target.value)}
                    aria-label="File to edit"
                    className="relay-select rounded-md border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-mono text-mono-md text-light-on-surface focus:border-light-primary focus:outline-none max-w-[420px]"
                  >
                    {editOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="font-mono text-mono-md text-light-on-surface-variant">No file open</span>
                )}
                {dirty && <span className="px-gutter-sm py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">Unsaved edits</span>}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={discardFile}
                  disabled={!dirty || saving}
                  className="px-2 py-1 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container disabled:opacity-40 font-label text-label-sm"
                >
                  Discard
                </button>
                <button
                  type="button"
                  id="btn-save-code"
                  onClick={saveFile}
                  disabled={!dirty || saving || editLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-40 font-label text-label-sm"
                >
                  <Ms name={saving ? "progress_activity" : "save"} className={`text-[14px] ${saving ? "animate-spin" : ""}`} />
                  Save
                </button>
              </div>
            </div>

            {!directory || !editFilePath ? (
              <div className="flex-1 rounded-lg border border-dashed border-light-outline-variant flex flex-col items-center justify-center gap-2 p-10 text-center min-h-[320px]">
                <Ms name="code" className="text-[26px] text-light-outline" />
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {!directory ? "Select a project to edit its files." : "Pick a file from the Explorer or Code Diff tab to start editing."}
                </p>
                <button
                  type="button"
                  onClick={() => (directory ? refreshDiff() : useApp.getState().setView("projects"))}
                  className="px-gutter-md py-1.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg"
                >
                  {directory ? "Refresh diff" : "Choose project"}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 flex-1 min-h-0">
                <span className="font-mono text-[11px] text-light-on-surface-variant">
                  UTF-8 · {editContent.split("\n").length} lines{editLoading ? " · loading…" : ""}
                </span>
                <textarea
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
                  placeholder={editLoading ? "Loading file…" : ""}
                  className="w-full flex-1 min-h-[360px] p-gutter-lg rounded-lg border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-md text-light-on-surface leading-[1.55] focus:outline-none focus:border-light-primary focus:ring-2 focus:ring-light-primary/15 resize-y"
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Composer (model selection lives in its bottom toolbar) */}
      <Composer provider={provider} disabledReason={readonlyReason} onSend={(text, files) => sendMessage(text, files)} />
    </section>
  );
}
