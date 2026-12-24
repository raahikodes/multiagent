import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MultiAgent — Unified AI Agent Workspace",
  description: "A centralized command center for your locally installed AI coding agent CLIs.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
