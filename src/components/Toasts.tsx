"use client";

import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  if (!toasts.length) return null;
  return (
    <div className="fixed top-16 right-6 z-[200] flex flex-col items-end gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto max-w-md flex items-start gap-2 px-gutter-lg py-gutter-sm rounded-md shadow-overlay font-label text-label-lg ${
            t.kind === "error"
              ? "bg-light-error text-light-on-error"
              : t.kind === "success"
                ? "bg-success text-on-success"
                : "bg-light-inverse-surface text-light-inverse-on-surface"
          }`}
        >
          <Ms name={t.kind === "error" ? "error" : t.kind === "success" ? "check_circle" : "info"} className="text-[17px] mt-px" />
          <span className="flex-1">{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="opacity-70 hover:opacity-100" aria-label="Dismiss notification">
            <Ms name="close" className="text-[16px]" />
          </button>
        </div>
      ))}
    </div>
  );
}
