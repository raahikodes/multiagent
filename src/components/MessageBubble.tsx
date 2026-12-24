"use client";

import { useState } from "react";
import type { Message, ProviderStatus } from "@/shared/types";
import { Icon, ProviderGlyph } from "./Icon";
import { Markdown } from "./Markdown";
import { formatDateTime, formatTokens } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";

export function ToolCallCard({ tool }: { tool: NonNullable<Message["toolCalls"]>[number] }) {
  const [open, setOpen] = useState(false);
  const icon = tool.status === "completed" ? "✓" : tool.status === "error" ? "!" : tool.status === "running" ? "◌" : "·";
  const statusClass = tool.status === "completed" ? "completed" : tool.status === "error" ? "error" : tool.status === "running" ? "running" : "pending";
  return (
    <div className="tool-card">
      <button type="button" onClick={() => setOpen((o) => !o)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "7px 11px", textAlign: "left", color: "var(--text-1)", fontSize: 12, fontWeight: 600 }}>
        <span className={`tool-status ${statusClass}`}>{icon}</span>
        <span>Tool call</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-2)", fontWeight: 500 }}>{tool.name}</span>
        <span style={{ marginLeft: "auto", color: "var(--text-3)", fontSize: 10.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
          {tool.status ?? "pending"}
          <Icon name="chevron" size={12} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
        </span>
      </button>
      {open && (
        <div className="tool-body">
          {tool.input && (
            <>
              <div className="tool-label">Input</div>
              <pre className="tool-pre">{tool.input}</pre>
            </>
          )}
          {tool.output && (
            <>
              <div className="tool-label">Output</div>
              <pre className="tool-pre">{tool.output}</pre>
            </>
          )}
          {!tool.input && !tool.output && <div className="tiny muted">No captured payload.</div>}
        </div>
      )}
    </div>
  );
}

export function MessageBubble({
  message,
  provider,
  streaming,
  showProvider = true,
}: {
  message: Message;
  provider?: ProviderStatus | { id: string; name: string; color: string; glyph: string };
  streaming?: boolean;
  showProvider?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";
  const isTool = message.role === "tool";
  return (
    <div className={`msg ${isUser ? "user" : "assistant"}`}>
      {isUser ? (
        <div className="msg-avatar">You</div>
      ) : provider ? (
        <ProviderGlyph provider={provider as any} size="md" />
      ) : (
        <div className="msg-avatar" style={{ background: "rgba(124,92,255,.2)" }}>AI</div>
      )}
      <div className="msg-body">
        <div className="msg-head">
          <span className="msg-author">{isUser ? "You" : isTool ? "Tool" : provider?.name ?? "Assistant"}</span>
          {!isUser && message.model && <span className="pill violet" style={{ fontSize: 9.5, padding: "1px 6px" }}>{message.model}</span>}
          <span className="msg-time">{formatDateTime(message.createdAt)}</span>
          {!isUser && message.tokens && (message.tokens.input || message.tokens.output) && (
            <span className="msg-time" title={`Input ${message.tokens.input ?? 0} · Output ${message.tokens.output ?? 0}`}>
              <Icon name="tokens" size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
              {formatTokens((message.tokens.input ?? 0) + (message.tokens.output ?? 0))} tokens
            </span>
          )}
          <div className="msg-actions">
            <button
              className="icon-btn"
              title="Copy message"
              onClick={async () => {
                if (hasBridge()) await bridge().clipboard.write(message.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              }}
            >
              <Icon name={copied ? "check" : "copy"} size={12.5} />
            </button>
          </div>
        </div>
        <div className="msg-content">
          {message.reasoning && (
            <details className="reasoning-box">
              <summary>Reasoning</summary>
              {message.reasoning}
            </details>
          )}
          {!isUser && showProvider && message.toolCalls && message.toolCalls.length > 0 && (
            <div style={{ marginBottom: message.content ? 8 : 0 }}>
              {message.toolCalls.map((t) => (
                <ToolCallCard key={t.id} tool={t} />
              ))}
            </div>
          )}
          {isUser ? (
            message.content
          ) : message.content ? (
            <Markdown content={message.content} />
          ) : streaming ? null : (
            <span className="muted" style={{ fontStyle: "italic" }}>
              No text content
            </span>
          )}
          {streaming && message.content && <span className="typing-cursor" />}
          {streaming && (
            <div className="stream-status">
              <span className="spinner" style={{ width: 11, height: 11 }} />
              {streaming ? (message.content ? "Streaming response…" : "Agent is working…") : ""}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
