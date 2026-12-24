"use client";

import { useApp } from "@/lib/store";
import { Icon } from "./Icon";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <Icon name={t.kind === "error" ? "alert" : t.kind === "success" ? "check" : "sparkle"} size={14} style={{ marginTop: 2, color: t.kind === "error" ? "var(--red)" : t.kind === "success" ? "var(--green)" : "var(--accent-2)" }} />
          <span style={{ flex: 1 }}>{t.message}</span>
          <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => dismiss(t.id)}>
            <Icon name="close" size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
