"use client";

import { useState } from "react";
import type { Message, ProviderStatus } from "@/shared/types";
import { Ms, ProviderLogo } from "./ProviderLogo";
import { Markdown } from "./Markdown";
import { formatTime } from "@/lib/format";
import { bridge, hasBridge } from "@/lib/bridge";

function summarizeTool(tool: NonNullable<Message["toolCalls"]>[number]): string {
  let detail = "";
  if (tool.input) {
    try {
      const parsed = JSON.parse(tool.input);
      const candidate = parsed.command || parsed.cmd || parsed.file_path || parsed.path || parsed.filePath || parsed.query || parsed.pattern || parsed.description || parsed.prompt;
      if (typeof candidate === "string") detail = candidate;
      else {
        const firstKey = Object.keys(parsed)[0];
        if (firstKey) detail = `${firstKey}: ${typeof parsed[firstKey] === "string" ? parsed[firstKey] : JSON.stringify(parsed[firstKey])}`;
      }
    } catch {
      detail = tool.input.split("\n")[0];
    }
  }
  detail = detail.replace(/\s+/g, " ").trim();
  return `${tool.name}${detail ? ` — ${detail.slice(0, 110)}${detail.length > 110 ? "…" : ""}` : ""}`;
}

export function ToolTimeline({ message }: { message: Message }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const tools = message.toolCalls ?? [];
  if (!tools.length) return null;
  return (
    <div className="flex flex-col gap-0.5 pl-gutter-lg border-l border-light-outline-variant">
      {tools.map((t) => {
        const status = t.status ?? "pending";
        const isShell = /shell|bash|command|exec|run|terminal/i.test(t.name);
        const completed = status === "completed";
        const icon = completed ? "check_circle" : status === "running" ? "progress_activity" : status === "error" ? "error" : "radio_button_unchecked";
        const iconColor = status === "error" ? "text-light-error" : completed ? (isShell ? "text-light-secondary" : "text-light-secondary") : status === "running" ? "text-light-primary" : "text-light-outline";
        const open = openId === t.id;
        return (
          <div key={t.id} className="flex flex-col">
            <button
              type="button"
              onClick={() => setOpenId(open ? null : t.id)}
              className="flex items-center gap-gutter-sm py-1 text-left rounded hover:bg-light-surface-container-low px-1 -mx-1 transition-colors"
              title="Click to inspect tool payload"
            >
              <Ms name={icon} className={`text-[16px] ${iconColor} ${status === "running" ? "animate-spin" : ""}`} />
              <span className={`font-mono text-mono-sm ${isShell && completed ? "text-light-on-surface" : "text-light-on-surface-variant"} truncate`}>{summarizeTool(t)}</span>
              {t.output && <Ms name={open ? "expand_less" : "expand_more"} className="text-[15px] text-light-outline ml-auto shrink-0" />}
            </button>
            {open && (
              <div className="ml-1 mb-2 mt-1 flex flex-col gap-2">
                {t.input && (
                  <div>
                    <div className="font-label text-[10px] uppercase tracking-wider text-light-outline mb-1">Input</div>
                    <pre className="font-mono text-mono-sm bg-light-surface-container-lowest border border-light-outline-variant rounded p-2 overflow-x-auto max-h-56 whitespace-pre-wrap break-words text-light-on-surface">{t.input}</pre>
                  </div>
                )}
                {t.output && (
                  <div>
                    <div className="font-label text-[10px] uppercase tracking-wider text-light-outline mb-1">Output</div>
                    <pre className="font-mono text-mono-sm bg-light-surface-container-lowest border border-light-outline-variant rounded p-2 overflow-x-auto max-h-64 whitespace-pre-wrap break-words text-light-on-surface-variant">{t.output}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MessageBubble({
  message,
  provider,
  streaming,
  changesCard,
}: {
  message: Message;
  provider?: ProviderStatus | { id: string; name: string; executable?: string; version?: string | null };
  streaming?: boolean;
  changesCard?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex flex-col gap-1 items-end">
        <div className="flex items-center gap-1">
          <span className="font-label text-label-sm text-light-outline">You · {formatTime(message.createdAt)}</span>
        </div>
        <div className="max-w-2xl px-gutter-lg py-gutter-md rounded-[14px] bg-white/80 backdrop-blur border border-light-outline-variant text-light-on-surface shadow-[0_1px_3px_rgba(30,22,85,0.05)]">
          <p className="font-body text-body-md text-light-on-surface whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-md group">
      <div className="flex items-center gap-gutter-sm">
        <span className="w-6 h-6 rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface inline-flex items-center justify-center shrink-0">
          {provider ? <ProviderLogo id={provider.id} name={provider.name} className="w-3.5 h-3.5" /> : <Ms name="smart_toy" className="text-[14px]" />}
        </span>
        <span className="font-label text-label-lg text-light-on-surface">{provider?.name ?? "Assistant"}</span>
        <span className="font-label text-label-sm text-light-outline tabular-nums">
          {formatTime(message.createdAt)}
          {message.model ? ` · ${message.model}` : ""}
        </span>
        {message.tokens && (message.tokens.input || message.tokens.output) ? (
          <span className="font-label text-label-sm text-light-outline tabular-nums hidden sm:inline">· {message.tokens.input ?? 0} in / {message.tokens.output ?? 0} out tokens</span>
        ) : null}
        <button
          type="button"
          className="ml-auto inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity text-light-on-surface-variant hover:text-light-on-surface"
          title="Copy message"
          onClick={async () => {
            if (hasBridge()) await bridge().clipboard.write(message.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          <Ms name={copied ? "check" : "content_copy"} className="text-[14px]" />
        </button>
      </div>

      {message.reasoning && (
        <details className="pl-gutter-md border-l-2 border-light-primary-container">
          <summary className="cursor-pointer font-label text-label-sm text-light-on-surface-variant select-none">Reasoning</summary>
          <div className="mt-1 font-body text-body-sm text-light-on-surface-variant whitespace-pre-wrap max-h-64 overflow-y-auto">{message.reasoning}</div>
        </details>
      )}

      {message.toolCalls && message.toolCalls.length > 0 && <ToolTimeline message={message} />}

      {message.content ? (
        <div>
          <Markdown content={message.content} />
          {streaming && <span className="typing-cursor" />}
        </div>
      ) : message.toolCalls && message.toolCalls.length > 0 ? null : streaming ? (
        <div className="flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant">
          <Ms name="progress_activity" className="text-[16px] text-light-primary animate-spin" />
          Working on it…
        </div>
      ) : (
        <p className="font-body text-body-sm text-light-on-surface-variant italic">No text content in this response.</p>
      )}

      {streaming && message.content && (
        <div className="flex items-center gap-2 font-label text-label-sm text-light-primary">
          <Ms name="progress_activity" className="text-[14px] animate-spin" />
          Streaming live output from the CLI…
        </div>
      )}

      {changesCard}
    </div>
  );
}
