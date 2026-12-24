"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Icon } from "./Icon";
import { basename } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";
import type { ProviderStatus } from "@/shared/types";

export function Composer({
  provider,
  isRunning,
  disabledReason,
  onSend,
}: {
  provider: ProviderStatus | null;
  isRunning: boolean;
  disabledReason?: string | null;
  onSend: (text: string, files: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const focusNonce = useApp((s) => s.composerFocusNonce);
  const openCompare = useApp((s) => s.openCompare);
  const openHandoff = useApp((s) => s.openHandoff);
  const activeProvider = useApp((s) => s.activeProvider);

  useEffect(() => {
    if (ref.current) {
      ref.current.style.height = "auto";
      ref.current.style.height = Math.min(220, Math.max(48, ref.current.scrollHeight)) + "px";
    }
  }, [text]);

  useEffect(() => {
    ref.current?.focus();
  }, [focusNonce, activeProvider]);

  const canSend = text.trim().length > 0 && !isRunning && !disabledReason;

  const handleSend = () => {
    if (!canSend) return;
    onSend(text.trim(), files);
    setText("");
    setFiles([]);
  };

  const attach = async () => {
    if (!hasBridge()) return;
    const picked = await bridge().dialog.pickFiles();
    if (picked?.length) setFiles((f) => [...new Set([...f, ...picked])]);
  };

  const caps = provider?.capabilities;

  return (
    <div className="composer-wrap">
      <div className="composer">
        {disabledReason && (
          <div style={{ padding: "10px 14px 0", fontSize: 11.5, color: "#fcd34d" }}>{disabledReason}</div>
        )}
        {files.length > 0 && (
          <div className="composer-files" style={{ paddingTop: 8 }}>
            {files.map((f) => (
              <span className="file-chip" key={f} title={f}>
                <Icon name="file" size={11} />
                <span>{basename(f)}</span>
                <button onClick={() => setFiles((prev) => prev.filter((x) => x !== f))} aria-label="Remove file">
                  <Icon name="close" size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.metaKey) {
              e.preventDefault();
              handleSend();
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={
            disabledReason
              ? "This conversation is read-only"
              : isRunning
                ? "Agent is running… press the stop button or Esc to cancel"
                : provider
                  ? `Message ${provider.name}${caps?.streaming ? " — streams live from the native CLI" : ""}…`
                  : "Select an agent to start"
          }
          rows={1}
          spellCheck={false}
        />
        <div className="composer-bar">
          <button className="btn btn-sm btn-ghost" onClick={attach} disabled={!provider?.installed} title="Attach files">
            <Icon name="paperclip" size={13} />
            Attach
          </button>
          {provider && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => openCompare(text.trim())}
              disabled={!provider.installed || isRunning}
              title="Ask multiple agents the same prompt and compare responses side by side"
            >
              <Icon name="compare" size={13} />
              Compare agents
            </button>
          )}
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => openHandoff()}
            disabled={isRunning}
            title="Continue this work in another agent with explicit context"
          >
            <Icon name="handoff" size={13} />
            Handoff
          </button>
          <div className="composer-bar-spacer" />
          <span className="composer-hint">
            {provider?.capabilities.streaming ? "Streaming" : "Buffered"} · Enter to send · Shift+Enter newline
          </span>
          {isRunning ? (
            <button className="send-btn stop" onClick={() => useApp.getState().stopActiveRun()} title="Stop (Esc)">
              <Icon name="stop" size={13} />
            </button>
          ) : (
            <button className="send-btn" onClick={handleSend} disabled={!canSend} title="Send (Enter)">
              <Icon name="send" size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
