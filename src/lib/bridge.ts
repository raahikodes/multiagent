import type { AppStoreData, Conversation, GlobalSearchResult, LocalConversation, Message, Project, ProviderId, ProviderStatus, RunEvent, RunOptions } from "@/shared/types";
import type { MultiagentBridge } from "../../electron/preload";

declare global {
  interface Window {
    multiagent: MultiagentBridge;
  }
}

export const bridge = (): MultiagentBridge => {
  if (typeof window === "undefined" || !window.multiagent) {
    throw new Error("MultiAgent bridge is only available inside the desktop app.");
  }
  return window.multiagent;
};

export const hasBridge = () => typeof window !== "undefined" && Boolean(window.multiagent);

export type {
  Conversation,
  GlobalSearchResult,
  LocalConversation,
  Message,
  Project,
  ProviderId,
  ProviderStatus,
  RunEvent,
  RunOptions,
  AppStoreData,
};

export type Bridge = MultiagentBridge;
