"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useActiveProvider, useActiveConversationRunning } from "@/lib/store";
import { Icon, ProviderGlyph } from "./Icon";
import { MessageBubble } from "./MessageBubble";
import { Composer } from "./Composer";
import { relativeTime, shortPath } from "@/lib/format";
import { hasBridge } from "@/lib/bridge";
import type { ProviderId } from "@/shared/types";

const SUGGESTIONS: Record<string, { title: string; desc: string; prompt: string }[]> = {
  default: [
    { title: "Explain this codebase", desc: "Map the architecture, entry points and key modules", prompt: "Explore this project and give me a concise architecture overview: entry points, main modules, and how data flows through the system." },
    { title: "Find and fix a bug", desc: "Trace an issue, propose a fix, and verify it", prompt: "Inspect this project for likely bugs or fragile areas. Pick the highest-impact one, explain the root cause, and fix it with tests." },
    { title: "Review recent changes", desc: "Review the current diff for correctness and risks", prompt: "Review the current uncommitted changes in this repository. Focus on correctness, edge cases, and maintainability. Summarize findings by severity." },
    { title: "Add a feature", desc: "Plan and implement a new capability end-to-end", prompt: "Help me implement a new feature in this project. First ask clarifying questions if needed, then implement it cleanly with tests and documentation." },
  ],
  claude: [
    { title: "Plan a refactor", desc: "Break a large refactor into safe, testable steps", prompt: "Analyze this codebase and propose a step-by-step refactoring plan for the most duplicated or complex module. Keep each step independently testable." },
    { title: "Write tests", desc: "Generate meaningful tests for core logic", prompt: "Identify the most important untested logic in this project and write focused tests for it, then run them." },
    { title: "Debug failing behavior", desc: "Reproduce, isolate and fix", prompt: "Investigate the current failing behavior in this project. Reproduce it, identify the root cause, fix it, and verify with tests." },
    { title: "Review a diff", desc: "Deep code review with actionable comments", prompt: "Review the current git diff. Look for bugs, edge cases, security issues, and style problems. Provide concrete, actionable feedback." },
  ],
  codex: [
    { title: "Implement a feature", desc: "Write code in the sandbox with approvals", prompt: "Implement the feature described in this project's TODOs (or pick the most valuable missing capability). Explain your plan briefly, then implement it." },
    { title: "Refactor module", desc: "Simplify code and improve structure", prompt: "Refactor the largest file in this project into smaller, well-tested modules while preserving behavior." },
    { title: "Fix failing tests", desc: "Diagnose and repair test failures", prompt: "Run the test suite, diagnose any failures, and fix them with minimal, targeted changes." },
    { title: "Add CI checks", desc: "Set up linting, tests and type checks", prompt: "Set up a CI workflow for this project that runs lint, typecheck and tests on every push and pull request." },
  ],
};

export function Workspace() {
  const provider = useActiveProvider();
  const activeProvider = useApp((s) => s.activeProvider);
  const messages = useApp((s) => s.messages);
  const messagesLoading = useApp((s) => s.messagesLoading);
  const meta = useApp((s) => s.activeConversationMeta);
  const running = useApp((s) => s.running);
  const activeConversationId = useApp((s) => s.activeConversationId);
  const projects = useApp((s) => s.projects);
  const activeProjectId = useApp((s) => s.activeProjectId);
  const composerModel = useApp((s) => s.composerModel);
  const composerEffort = useApp((s) => s.composerEffort);
  const composerMode = useApp((s) => s.composerMode);
  const composerSandbox = useApp((s) => s.composerSandbox);
  const composerApproval = useApp((s) => s.composerApproval);
  const setComposer = useApp((s) => s.setComposer);
  const sendMessage = useApp((s) => s.sendMessage);
  const newConversation = useApp((s) => s.newConversation);
  const openHandoff = useApp((s) => s.openHandoff);
  const isRunning = useActiveConversationRunning();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState(true);
  const [customModel, setCustomModel] = useState(false);

  const project = projects.find((p) => p.id === activeProjectId);
  const providerRunning = running.some((r) => r.providerId === activeProvider);

  // reset custom model toggle when switching providers
  useEffect(() => {
    setCustomModel(false);
  }, [activeProvider]);

  // Initialize model selection when provider changes and nothing selected
  useEffect(() => {
    if (!provider) return;
    if (!composerModel && provider.models?.length) {
      setComposer({ model: provider.models[0].id });
    }
  }, [provider, composerModel, setComposer]);

  useEffect(() => {
    if (stick && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, stick, isRunning]);

  const readonlyReason = useMemo(() => {
    if (!provider) return null;
    if (!provider.installed) return null;
    if (meta && meta.source === "imported" && (!meta.resumable || !provider.capabilities.resume)) {
      return "This historical conversation is read-only — this provider does not expose session resume through its CLI.";
    }
    return null;
  }, [meta, provider]);

  const messagesWithStreaming = messages;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const streamingMessageId = isRunning ? lastAssistantId : null;

  const suggestions = SUGGESTIONS[activeProvider] ?? SUGGESTIONS.default;

  const modelValue = customModel ? "__custom" : composerModel;
  const knownModels = provider?.models ?? [];

  if (!provider) {
    return (
      <div className="workspace-main">
        <div className="empty-state">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  return (
    <div className="workspace-main">
      <div className="workspace-header">
        {meta ? (
          <span className="conv-title" title={meta.title}>
            {meta.title}
          </span>
        ) : (
          <span className="conv-title muted" style={{ fontWeight: 500 }}>
            New conversation
          </span>
        )}
        {meta?.source === "imported" && <span className="pill amber">Imported history</span>}
        {meta?.source === "local" && <span className="pill cyan">Live session</span>}
        <div style={{ width: 1, height: 18, background: "var(--border)", margin: "0 2px" }} />

        {provider.capabilities.modelSelection && (
          <>
            {knownModels.length > 0 && (
              <select
                className="select-chip"
                value={modelValue}
                onChange={(e) => {
                  if (e.target.value === "__custom") {
                    setCustomModel(true);
                    const v = window.prompt("Model identifier", composerModel || "") || "";
                    if (v) setComposer({ model: v });
                  } else {
                    setCustomModel(false);
                    setComposer({ model: e.target.value });
                  }
                }}
                title="Model"
              >
                {knownModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                {composerModel && !knownModels.some((m) => m.id === composerModel) && <option value={composerModel}>{composerModel}</option>}
                <option value="__custom">Custom model…</option>
              </select>
            )}
            {(knownModels.length === 0 || customModel) && (
              <input
                className="input"
                style={{ width: 150, padding: "5px 8px", fontSize: 12 }}
                placeholder="Model id"
                value={composerModel}
                onChange={(e) => setComposer({ model: e.target.value })}
              />
            )}
          </>
        )}

        {provider.capabilities.reasoningEffort && provider.efforts.length > 0 && (
          <select
            className="select-chip"
            value={composerEffort}
            onChange={(e) => setComposer({ effort: e.target.value })}
            title="Reasoning effort"
          >
            <option value="">Default effort</option>
            {provider.efforts.map((e) => (
              <option key={e} value={e}>
                effort: {e}
              </option>
            ))}
          </select>
        )}

        {provider.id === "antigravity" && (
          <select className="select-chip" value={composerMode} onChange={(e) => setComposer({ mode: e.target.value })} title="Execution mode">
            <option value="">Default mode</option>
            <option value="plan">plan</option>
            <option value="accept-edits">accept-edits</option>
            <option value="auto">auto</option>
          </select>
        )}

        {provider.capabilities.sandbox && provider.id !== "antigravity" && (
          <button
            className={`btn btn-sm ${composerSandbox ? "active" : ""}`}
            style={composerSandbox ? { borderColor: "rgba(124,92,255,.5)", color: "#c4b5fd", background: "rgba(124,92,255,.12)" } : undefined}
            onClick={() => setComposer({ sandbox: !composerSandbox })}
            title="Run with sandbox restrictions (provider-specific)"
          >
            Sandbox {composerSandbox ? "on" : "off"}
          </button>
        )}
        {provider.id === "antigravity" && (
          <button
            className={`btn btn-sm ${composerSandbox ? "active" : ""}`}
            style={composerSandbox ? { borderColor: "rgba(124,92,255,.5)", color: "#c4b5fd", background: "rgba(124,92,255,.12)" } : undefined}
            onClick={() => setComposer({ sandbox: !composerSandbox })}
            title="Run agy with --sandbox"
          >
            Sandbox
          </button>
        )}

        {provider.capabilities.approvals && (
          <select
            className="select-chip"
            value={composerApproval}
            onChange={(e) => setComposer({ approval: e.target.value })}
            title="Approval mode (provider-native flags)"
          >
            <option value="default">Approvals: native</option>
            <option value="auto">Approvals: auto-approve</option>
          </select>
        )}

        <div style={{ flex: 1 }} />

        {project && (
          <span className="pill" title={`${project.directory}${project.vcs?.branch ? ` · ${project.vcs.branch}` : ""}`}>
            <Icon name="branch" size={11} />
            {project.vcs?.branch ?? "no git"} · {shortPath(project.directory)}
          </span>
        )}
        {providerRunning && (
          <span className="pill cyan">
            <span className="running-pulse" style={{ width: 10, height: 10, borderWidth: 1.5 }} />
            {running.filter((r) => r.providerId === activeProvider).length} running
          </span>
        )}
        <button className="icon-btn" onClick={() => newConversation()} title="New conversation (⌘N)">
          <Icon name="plus" size={16} />
        </button>
      </div>

      {meta && meta.source === "imported" && (
        <div style={{ padding: "10px 24px 0", maxWidth: 910, margin: "0 auto", width: "100%" }}>
          <div className="banner info" style={{ marginBottom: 0 }}>
            <Icon name="history" size={14} />
            <span>
              Imported from <strong>{provider.name}</strong> history on {relativeTime(meta.createdAt)} · {meta.messageCount} messages
              {meta.resumable && provider.capabilities.resume
                ? " · send a message to continue natively in the same CLI session."
                : " · read-only (session resume is not supported by this provider)."}
            </span>
            {meta.resumable && provider.capabilities.resume && (
              <span className="pill green" style={{ marginLeft: "auto", flexShrink: 0 }}>
                Resume capable
              </span>
            )}
          </div>
        </div>
      )}

      {messages.length === 0 && !meta ? (
        <div className="empty-state">
          <div className="empty-inner">
            <ProviderGlyph provider={provider} size="xl" style={{ margin: "0 auto 16px" }} />
            <h2 className="empty-title">{provider.installed ? `Work with ${provider.name}` : `${provider.name} is not installed yet`}</h2>
            <p className="empty-sub">
              {provider.installed
                ? `${provider.tagline}. MultiAgent drives your locally installed CLI directly — your authentication, configuration and sessions stay native to ${provider.name}.`
                : `MultiAgent integrates with the real ${provider.name} CLI. Install it on your machine, then refresh detection in the Providers dashboard.`}
            </p>
            <div className="capability-row">
              {Object.entries(provider.capabilities)
                .filter(([, on]) => on)
                .map(([key]) => (
                  <span className="pill violet" key={key}>
                    {key.replace(/([A-Z])/g, " $1").toLowerCase()}
                  </span>
                ))}
              {provider.version && <span className="pill green">v{provider.version}</span>}
            </div>
            {!provider.installed ? (
              <div style={{ marginTop: 20, display: "flex", justifyContent: "center" }}>
                <button className="btn btn-primary" onClick={() => useApp.getState().setView("providers")}>
                  <Icon name="providers" size={14} />
                  Open Providers dashboard
                </button>
              </div>
            ) : (
              <div className="suggestion-grid">
                {suggestions.map((s) => (
                  <button
                    key={s.title}
                    className="suggestion"
                    onClick={() => {
                      useApp.getState().setComposer({ model: composerModel || provider.models?.[0]?.id || "" });
                      sendMessage(s.prompt);
                    }}
                  >
                    <div className="suggestion-title">{s.title}</div>
                    <div className="suggestion-desc">{s.desc}</div>
                  </button>
                ))}
              </div>
            )}
            {!project && provider.installed && (
              <p className="tiny muted" style={{ marginTop: 16 }}>
                Tip: add a project in the Projects tab so every agent runs in the right working directory.
              </p>
            )}
          </div>
        </div>
      ) : (
        <div
          className="messages-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 90);
          }}
        >
          <div className="messages-inner">
            {messagesLoading && (
              <div className="flex" style={{ justifyContent: "center", padding: 30, color: "var(--text-2)" }}>
                <span className="spinner" /> Loading conversation history…
              </div>
            )}
            {!messagesLoading && messages.length === 0 && meta && (
              <div className="empty-list">No readable messages were found in this conversation.</div>
            )}
            {messagesWithStreaming.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                provider={provider}
                streaming={streamingMessageId === m.id && isRunning}
              />
            ))}
            {!isRunning && messages.length > 0 && (
              <div className="flex" style={{ justifyContent: "center", paddingTop: 4, gap: 8 }}>
                <button className="btn btn-sm btn-ghost" onClick={() => openHandoff()} title="Continue with another agent">
                  <Icon name="handoff" size={12} />
                  Continue with another agent
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <Composer provider={provider} isRunning={isRunning} disabledReason={readonlyReason} onSend={(text, files) => sendMessage(text, files)} />
    </div>
  );
}
