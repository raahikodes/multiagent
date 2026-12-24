"use client";

export function Ms({
  name,
  className = "text-[18px]",
  filled = false,
  style,
  title,
}: {
  name: string;
  className?: string;
  filled?: boolean;
  style?: React.CSSProperties;
  title?: string;
}) {
  return (
    <span className={`material-symbols-outlined ${filled ? "filled" : ""} ${className}`} style={style} aria-hidden={title ? undefined : true} title={title}>
      {name}
    </span>
  );
}

/**
 * Provider identity tile in the original MultiAgent style: a colored gradient
 * glyph tile (OC, CX, AG, CC, GM, AI, CU…). Size is derived from the width
 * utility passed in className so the same component works from 12px chips up
 * to 56px hero tiles.
 */
const PROVIDER_STYLES: Record<string, { glyph: string; from: string; to: string }> = {
  opencode: { glyph: "OC", from: "#fb923c", to: "#ea580c" },
  codex: { glyph: "CX", from: "#10b981", to: "#047857" },
  antigravity: { glyph: "AG", from: "#4285f4", to: "#0ea5a4" },
  claude: { glyph: "CC", from: "#e08b6d", to: "#c2622f" },
  gemini: { glyph: "GM", from: "#a78bfa", to: "#7c3aed" },
  aider: { glyph: "AI", from: "#34d399", to: "#0d9488" },
  cursor: { glyph: "CU", from: "#818cf8", to: "#5b5ef0" },
};

const CHIP_STYLES: [string, string][] = [
  ["#8b9cf7", "#64748b"],
  ["#f4a261", "#d97706"],
  ["#a78bfa", "#7c3aed"],
  ["#34d399", "#059669"],
  ["#38bdf8", "#0284c7"],
  ["#f472b6", "#db2777"],
];

function sizeFromClass(className: string): number {
  const px = className.match(/(?:^|\s)w-\[(\d+(?:\.\d+)?)px\]/);
  if (px) return Number(px[1]);
  const scale = className.match(/(?:^|\s)w-(\d+(?:\.\d+)?)(?:\s|$)/);
  if (scale) return Number(scale[1]) * 4;
  return 18;
}

function glyphFor(id: string, name?: string) {
  if (PROVIDER_STYLES[id]) return PROVIDER_STYLES[id];
  const words = (name || "CLI").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const glyph = (words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 2) || "++").toUpperCase();
  let h = 0;
  for (let i = 0; i < (name || id).length; i++) h = (h * 31 + (name || id).charCodeAt(i)) | 0;
  const [from, to] = CHIP_STYLES[Math.abs(h) % CHIP_STYLES.length];
  return { glyph, from, to };
}

export function ProviderLogo({
  id,
  name,
  className = "w-[18px] h-[18px]",
}: {
  id: string;
  name?: string;
  className?: string;
}) {
  const style = glyphFor(id, name);
  const size = sizeFromClass(className);
  const radius = size <= 14 ? 4 : size <= 20 ? 6 : size <= 30 ? 8 : size <= 42 ? 11 : 16;
  const fontSize = size <= 14 ? 6 : size <= 18 ? 7.5 : size <= 22 ? 9 : size <= 30 ? 11.5 : size <= 42 ? 14.5 : 22;
  return (
    <span
      className={`provider-glyph inline-flex items-center justify-center shrink-0 select-none ${className}`}
      title={name}
      aria-hidden="true"
      style={{
        background: `linear-gradient(135deg, ${style.from} 0%, ${style.to} 100%)`,
        borderRadius: radius,
        fontSize,
        fontWeight: 800,
        letterSpacing: "-0.03em",
        lineHeight: 1,
        color: "#fff",
        textShadow: "0 1px 1px rgba(0,0,0,0.12)",
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 ${Math.max(1, Math.round(size / 14))}px ${Math.max(3, Math.round(size / 3))}px rgba(30, 22, 85, 0.18)`,
        overflow: "hidden",
      }}
    >
      {style.glyph}
    </span>
  );
}

export function StatusBadge({
  tone = "secondary",
  children,
  className = "",
}: {
  tone?: "secondary" | "success" | "warning" | "error" | "neutral" | "violet";
  children: React.ReactNode;
  className?: string;
}) {
  const tones: Record<string, string> = {
    secondary: "bg-light-secondary-container text-light-on-secondary-container",
    success: "bg-success-container text-on-success-container",
    warning: "bg-warning-container text-on-warning-container",
    error: "bg-light-error-container text-light-on-error-container",
    neutral: "bg-light-surface-container text-light-on-surface-variant",
    violet: "bg-light-primary/10 text-light-primary ring-1 ring-inset ring-light-primary/20",
  };
  return <span className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${tones[tone]} ${className}`}>{children}</span>;
}
