"use client";

import dynamic from "next/dynamic";

const AppShell = dynamic(() => import("@/components/AppShell"), { ssr: false, loading: () => <div className="app-root" /> });

export default function Page() {
  return <AppShell />;
}
