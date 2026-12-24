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

export function ProviderLogo({
  id,
  name,
  className = "w-[18px] h-[18px]",
}: {
  id: string;
  name?: string;
  className?: string;
}) {
  if (id === "codex") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.896zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
      </svg>
    );
  }
  if (id === "opencode") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path fillRule="evenodd" clipRule="evenodd" d="M4 3h16v18H4V3zm3.5 3.5v11h9v-11h-9z" fill="currentColor" />
        <rect x="9.5" y="9" width="5" height="6" fill="currentColor" opacity="0.45" />
      </svg>
    );
  }
  if (id === "antigravity") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="agy-grad" x1="2" y1="20" x2="22" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3186FF" />
            <stop offset="38%" stopColor="#00B95C" />
            <stop offset="72%" stopColor="#FFE432" />
            <stop offset="100%" stopColor="#FC413D" />
          </linearGradient>
        </defs>
        <path
          d="M12 3.2C9.7 3.2 8.2 5.4 6.7 9.6L3.4 18.8C2.9 20.1 3.9 21 5.1 20.4C6.9 19.4 8.2 17.5 9.3 14.9C10.2 12.8 11 11.4 12 11.4C13 11.4 13.8 12.8 14.7 14.9C15.8 17.5 17.1 19.4 18.9 20.4C20.1 21 21.1 20.1 20.6 18.8L17.3 9.6C15.8 5.4 14.3 3.2 12 3.2Z"
          fill="url(#agy-grad)"
        />
      </svg>
    );
  }
  if (id === "claude") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.2l1.45 5.45 4.42-3.57-2.08 5.23 5.58-.53-4.63 3.3 4.63 3.3-5.58-.53 2.08 5.23-4.42-3.57L12 21.8l-1.45-5.45-4.42 3.57 2.08-5.23-5.58.53 4.63-3.3-4.63-3.3 5.58.53-2.08-5.23 4.42 3.57L12 2.2z"
          fill="#D97757"
        />
      </svg>
    );
  }
  if (id === "gemini") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "aider") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l7 4v5c0 4.4-2.9 7.8-7 9-4.1-1.2-7-4.6-7-9V7l7-4z" />
        <path d="M9.5 12.5l1.8 1.8 3.4-4" />
      </svg>
    );
  }
  if (id === "cursor") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 3l14 8-6.2 1.8L9 19z" fill="currentColor" />
        <path d="M13.2 12.8L19 21" strokeLinecap="round" />
      </svg>
    );
  }
  if (id.startsWith("custom")) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  );
}

export function StatusBadge({
  tone = "secondary",
  children,
  className = "",
}: {
  tone?: "secondary" | "success" | "warning" | "error" | "neutral";
  children: React.ReactNode;
  className?: string;
}) {
  const tones: Record<string, string> = {
    secondary: "bg-light-secondary-container text-light-on-secondary-container",
    success: "bg-success-container text-on-success-container",
    warning: "bg-warning-container text-on-warning-container",
    error: "bg-light-error-container text-light-on-error-container",
    neutral: "bg-light-surface-container text-light-on-surface-variant",
  };
  return <span className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${tones[tone]} ${className}`}>{children}</span>;
}
