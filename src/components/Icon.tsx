"use client";

import type { CSSProperties } from "react";
import type { ProviderId, ProviderStatus } from "@/shared/types";

const SIZES = { sm: 22, md: 28, lg: 36, xl: 48 };

export function ProviderGlyph({
  provider,
  size = "md",
  status,
  style,
}: {
  provider?: Pick<ProviderStatus, "id" | "name" | "color" | "glyph"> | { id: ProviderId; name: string; color: string; glyph: string };
  size?: keyof typeof SIZES;
  status?: ProviderStatus["health"];
  style?: CSSProperties;
}) {
  const px = SIZES[size];
  const bg = provider?.color ?? "#64748b";
  const glyph = provider?.glyph ?? "??";
  const fontSize = size === "sm" ? 8.5 : size === "md" ? 10 : size === "lg" ? 12.5 : 16;
  return (
    <span
      className="provider-glyph"
      title={provider?.name}
      style={{
        width: px,
        height: px,
        minWidth: px,
        fontSize,
        borderRadius: size === "sm" ? 7 : size === "md" ? 9 : 11,
        background: `linear-gradient(135deg, ${bg}, ${shade(bg, -34)})`,
        ...style,
      }}
    >
      {glyph}
      {status && (
        <span
          className={`status-dot ${status}`}
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: 8,
            height: 8,
            border: "1.5px solid #0d1016",
          }}
        />
      )}
    </span>
  );
}

function shade(hex: string, percent: number): string {
  try {
    const n = parseInt(hex.replace("#", ""), 16);
    const amt = Math.round(2.55 * percent);
    const R = Math.max(0, Math.min(255, (n >> 16) + amt));
    const G = Math.max(0, Math.min(255, ((n >> 8) & 0x00ff) + amt));
    const B = Math.max(0, Math.min(255, (n & 0x0000ff) + amt));
    return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
  } catch {
    return hex;
  }
}

export type IconName =
  | "workspace"
  | "history"
  | "projects"
  | "providers"
  | "terminal"
  | "panel"
  | "sidebar"
  | "plus"
  | "search"
  | "send"
  | "stop"
  | "paperclip"
  | "folder"
  | "file"
  | "star"
  | "archive"
  | "trash"
  | "copy"
  | "check"
  | "chevron"
  | "gear"
  | "refresh"
  | "external"
  | "close"
  | "play"
  | "branch"
  | "handoff"
  | "compare"
  | "sparkle"
  | "alert"
  | "clock"
  | "message"
  | "tokens"
  | "download"
  | "edit"
  | "command";

const PATHS: Record<IconName, string> = {
  workspace: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  projects: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  providers: "M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  terminal: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 9l3 3-3 3M12 15h5",
  panel: "M3 4h18v16H3zM15 4v16",
  sidebar: "M3 4h18v16H3zM9 4v16",
  plus: "M12 5v14M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  stop: "M6 6h12v12H6z",
  paperclip: "M21.4 11.1l-9.2 9.2a5 5 0 0 1-7.1-7.1l9.6-9.6a3.3 3.3 0 0 1 4.7 4.7l-9.4 9.4a1.7 1.7 0 0 1-2.4-2.4l8.6-8.6",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6",
  star: "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z",
  archive: "M3 4h18v4H3zM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4",
  trash: "M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6",
  copy: "M9 9h11v11H9zM5 15H3V3h12v2",
  check: "M20 6L9 17l-5-5",
  chevron: "M6 9l6 6 6-6",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  refresh: "M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5",
  external: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3",
  close: "M18 6L6 18M6 6l12 12",
  play: "M6 3l14 9-14 9z",
  branch: "M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9c0 6-12 3-12 9",
  handoff: "M5 12h14M13 6l6 6-6 6",
  compare: "M8 3v18M16 3v18M3 8h5M16 8h5M3 16h5M16 16h5",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 17l.9 2.1L22 20l-2.1.9L19 23l-.9-2.1L16 20l2.1-.9z",
  alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  message: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  tokens: "M4 7h16M4 12h16M4 17h10",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  command: "M18 3a3 3 0 0 0-3 3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 0 0 0-6z",
};

export function Icon({ name, size = 15, strokeWidth = 1.7, className, style }: { name: IconName; size?: number; strokeWidth?: number; className?: string; style?: CSSProperties }) {
  const filled = name === "star" || name === "send" || name === "play" || name === "stop" || name === "sparkle";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? 1.2 : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
