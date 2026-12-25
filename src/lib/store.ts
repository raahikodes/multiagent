"use client";

import { create } from "zustand";
import type { Conversation, GitDiffMode, LocalConversation, Message, Project, ProviderId, ProviderStatus, RunEvent, RunOptions, TokenUsage, ToolCall } from "@/shared/types";
import { bridge, hasBridge } from "./bridge";
import { basename, truncate, uid } from "./format";

export type View = "workspace" | "shell" | "history" | "projects" | "providers";
export type Theme = "light" | "dark";
export type RightTab = "context" | "source";
export type DiffViewMode = "split" | "inline";
export interface DiffTarget {
  mode: GitDiffMode;
  path?: string;
  commit?: string;
  /** Bumped on each explicit open so the diff viewer always reloads and focuses the requested file. */
  nonce?: number;
}

export const SIDEBAR_MIN_WIDTH = 208;
export const SIDEBAR_MAX_WIDTH = 420;
export const SIDEBAR_DEFAULT_WIDTH = 264;
function clampSidebarWidth(width: number): number {
  const n = Number.isFinite(width) ? width : SIDEBAR_DEFAULT_WIDTH;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(n)));
}

function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem("ma-theme", theme);
  } catch {}
}

export interface RunInfo {
  runId: string;
  providerId: ProviderId;
  conversationId?: string;
  startedAt: number;
  label?: string;
}

export interface CompareSlot {
  providerId: ProviderId;
  model: string;
  status: "queued" | "running" | "done" | "error";
  content: string;
  reasoning: string;
  toolCalls: ToolCall[];
  sessionId?: string;
  tokens?: TokenUsage;
  error?: string;
  durationMs?: number;
  startedAt?: number;
}

export interface CompareState {
  open: boolean;
  prompt: string;
  slots: CompareSlot[];
}

export interface HandoffState {
  open: boolean;
  targetProvider: ProviderId | null;
  instruction: string;
  sourceProvider: ProviderId;
  sourceTitle: string;
}

export interface TerminalTab {
  id: string;
  title: string;
  kind: "shell" | "agent";
  providerId?: ProviderId;
  command?: string;
  args?: string[];
  cwd: string;
  started: boolean;
  exited?: boolean;
  exitCode?: number;
  pid?: number;
  shell?: string;
  startedAt?: number;
  bootstrap?: boolean;
}

export interface Toast {
  id: string;
  message: string;
  kind: "info" | "success" | "error";
}

interface RunMeta {
  providerId: ProviderId;
  conversationId?: string;
  assistantMessageId?: string;
  compareIndex?: number;
  startedAt: number;
}

const runMeta = new Map<string, RunMeta>();
let listenersAttached = false;

interface AppState {
  ready: boolean;
  home: string;
  platform: string;
  view: View;
  /** Which contextual section the left rail shows; independent of the main view so opening a chat from Projects/History keeps that rail. */
  rail: View;
  theme: Theme;
  activeProvider: ProviderId;
  providers: ProviderStatus[];
  providersLoading: boolean;
  projects: (Project & { exists?: boolean })[];
  activeProjectId: string | null;
  prefs: {
    customExecutables: Partial<Record<ProviderId, string>>;
    customProviders?: { id: string; name: string; executable: string; historyPath?: string }[];
    favorites: Record<string, boolean>;
    archived: Record<string, boolean>;
    conversationTitles: Record<string, string>;
    hiddenConversations: Record<string, boolean>;
    projectAliases: Record<string, string>;
    hiddenProviders: ProviderId[];
    activeProjectId: string | null;
    defaultProvider: ProviderId;
    sidebarCollapsed: boolean;
    sidebarWidth: number;
    theme: Theme;
  };
  conversations: Partial<Record<ProviderId, Conversation[]>>;
  loadingHistory: Partial<Record<ProviderId, boolean>>;
  activeConversationId: string | null;
  activeConversationMeta: Conversation | null;
  messages: Message[];
  messagesLoading: boolean;
  running: RunInfo[];
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  rightPanelOpen: boolean;
  terminalOpen: boolean;
  terminalTabs: TerminalTab[];
  activeTerminalId: string | null;
  shellInfo: { shell: string; shellName: string; shellVersion: string; node: string; platform: string };
  terminalHeight: number;
  paletteOpen: boolean;
  compare: CompareState;
  handoff: HandoffState;
  toasts: Toast[];
  composerModel: string;
  composerEffort: string;
  composerMode: string;
  composerSandbox: boolean;
  composerApproval: string;
  composerFocusNonce: number;
  activeRunId: string | null;
  contextUsage: { input: number; output: number; max?: number } | null;
  runLogs: { at: number; providerId: ProviderId; line: string }[];
  workspaceTab: "chat" | "diff" | "edit";
  selectedEditFile: string | null;
  rightTab: RightTab;
  gitDrafts: Record<string, string>;
  diffViewMode: DiffViewMode;
  diffTarget: DiffTarget | null;
  addCliOpen: boolean;

  init: () => Promise<void>;
  setView: (v: View) => void;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  setActiveProvider: (id: ProviderId) => void;
  refreshProviders: () => Promise<void>;
  detectProvider: (id: ProviderId, customExecutable?: string) => Promise<ProviderStatus | null>;
  loadHistory: (providerId: ProviderId, fresh?: boolean) => Promise<void>;
  setActiveProject: (id: string | null) => void;
  saveProject: (input: Partial<Project> & { name: string; directory: string }) => Promise<Project | null>;
  removeProject: (id: string) => Promise<void>;
  refreshProjects: () => Promise<void>;
  openConversation: (conv: Conversation) => Promise<void>;
  newConversation: () => void;
  toggleFavorite: (conv: Conversation) => Promise<void>;
  toggleArchive: (conv: Conversation) => Promise<void>;
  renameConversation: (conv: Conversation, title: string) => Promise<boolean>;
  deleteConversations: (convs: Conversation[]) => Promise<number>;
  setProjectAlias: (key: string, alias: string) => Promise<boolean>;
  deleteLocal: (conv: Conversation) => Promise<void>;
  sendMessage: (text: string, files?: string[]) => Promise<void>;
  stopActiveRun: () => void;
  setComposer: (patch: { model?: string; effort?: string; mode?: string; sandbox?: boolean; approval?: string }) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number, persist?: boolean) => void;
  toggleRightPanel: () => void;
  toggleTerminal: (open?: boolean) => void;
  launchTerminal: (opts: { kind: "shell" | "agent"; providerId?: ProviderId; title?: string; command?: string; args?: string[]; cwd?: string; bootstrap?: boolean }) => void;
  markTerminalStarted: (id: string, meta?: { pid?: number; shell?: string }) => void;
  markTerminalExited: (id: string, code?: number) => void;
  setActiveTerminal: (id: string | null) => void;
  closeTerminalTab: (id: string) => void;
  setTerminalHeight: (h: number) => void;
  setPaletteOpen: (open: boolean) => void;
  setWorkspaceTab: (tab: "chat" | "diff" | "edit") => void;
  setSelectedEditFile: (file: string | null) => void;
  setRightTab: (tab: RightTab) => void;
  setGitDraft: (directory: string, text: string) => void;
  setDiffViewMode: (mode: DiffViewMode) => void;
  setDiffTarget: (target: DiffTarget | null) => void;
  openGitDiff: (target: DiffTarget) => void;
  openCodeFile: (file: string) => void;
  setAddCliOpen: (open: boolean) => void;
  addCustomProvider: (args: { name: string; executable: string; historyPath?: string }) => Promise<ProviderStatus | null>;
  removeCustomProvider: (id: ProviderId) => Promise<void>;
  pushToast: (message: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: string) => void;
  openCompare: (prompt: string) => void;
  closeCompare: () => void;
  launchCompare: (prompt: string, selections: { providerId: ProviderId; model: string }[]) => Promise<void>;
  openHandoff: () => void;
  closeHandoff: () => void;
  setHandoffTarget: (providerId: ProviderId | null) => void;
  setHandoffInstruction: (text: string) => void;
  runHandoff: () => Promise<void>;
  handleRunEvent: (event: RunEvent) => void;
  applyEventToMessage: (meta: RunMeta, event: RunEvent) => void;
  applyCompareEvent: (meta: RunMeta, event: RunEvent) => void;
  persistLocal: (local: LocalConversation) => void;
  updateConversationNativeId: (conversationId: string, nativeId: string) => void;
}

function localToConversation(c: LocalConversation): Conversation & { local: LocalConversation } {
  return {
    id: c.id,
    providerId: c.providerId,
    nativeId: c.nativeId || "",
    title: c.title,
    projectPath: c.projectPath || null,
    directory: c.projectPath || null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    model: c.model,
    tokens: c.tokens,
    messageCount: c.messages.length,
    preview: c.messages.filter((m) => m.role === "assistant").slice(-1)[0]?.content?.slice(0, 120) || "",
    favorite: false,
    archived: false,
    resumable: Boolean(c.nativeId),
    source: "local",
    local: c,
  };
}

function newLocalConversation(providerId: ProviderId, projectPath: string, model: string | null): LocalConversation {
  const now = Date.now();
  return {
    id: `local:${uid("c")}`,
    providerId,
    nativeId: null,
    title: "New conversation",
    projectPath,
    model,
    messages: [],
    createdAt: now,
    updatedAt: now,
    tokens: {},
  };
}

const DEFAULT_PREFS: AppState["prefs"] = {
  customExecutables: {},
  customProviders: [],
  favorites: {},
  archived: {},
  conversationTitles: {},
  hiddenConversations: {},
  projectAliases: {},
  hiddenProviders: [],
  activeProjectId: null,
  defaultProvider: "opencode",
  sidebarCollapsed: false,
  sidebarWidth: 264,
  theme: "light",
};

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  home: "",
  platform: "",
  view: "shell",
  rail: "shell",
  theme: "light",
  activeProvider: "opencode",
  providers: [],
  providersLoading: true,
  projects: [],
  activeProjectId: null,
  prefs: DEFAULT_PREFS,
  conversations: {},
  loadingHistory: {},
  activeConversationId: null,
  activeConversationMeta: null,
  messages: [],
  messagesLoading: false,
  running: [],
  sidebarCollapsed: false,
  sidebarWidth: 264,
  rightPanelOpen: true,
  terminalOpen: true,
  terminalTabs: [],
  activeTerminalId: null,
  shellInfo: { shell: "/bin/zsh", shellName: "zsh", shellVersion: "", node: "", platform: "" },
  terminalHeight: 300,
  paletteOpen: false,
  compare: { open: false, prompt: "", slots: [] },
  handoff: { open: false, targetProvider: null, instruction: "", sourceProvider: "opencode", sourceTitle: "" },
  toasts: [],
  composerModel: "",
  composerEffort: "",
  composerMode: "",
  composerSandbox: false,
  composerApproval: "default",
  composerFocusNonce: 0,
  activeRunId: null,
  contextUsage: null,
  runLogs: [],
  workspaceTab: "chat",
  selectedEditFile: null,
  rightTab: "context",
  gitDrafts: {},
  diffViewMode: "split",
  diffTarget: null,
  addCliOpen: false,

  init: async () => {
    if (!hasBridge()) return;
    const b = bridge();
    if (!listenersAttached) {
      listenersAttached = true;
      b.run.onEvent((event) => get().handleRunEvent(event));
    }
    try {
      const [info, prefs, projects, providers, shellInfo] = await Promise.all([
        b.app.info(),
        b.prefs.get(),
        b.projects.list(),
        b.providers.list(),
        b.app.shellInfo(),
      ]);
      const mergedPrefs = { ...DEFAULT_PREFS, ...prefs };
      const activeProjectId = projects.some((p: any) => p.id === mergedPrefs.activeProjectId)
        ? mergedPrefs.activeProjectId
        : (projects[0]?.id ?? null);
      const defaultProvider = mergedPrefs.defaultProvider || "opencode";
      const theme: Theme = mergedPrefs.theme === "dark" ? "dark" : "light";
      applyTheme(theme);
      set({
        theme,
        ready: true,
        home: info.home,
        platform: info.platform,
        prefs: { ...mergedPrefs, activeProjectId },
        projects: projects,
        activeProjectId,
        providers,
        providersLoading: false,
        shellInfo: shellInfo ?? get().shellInfo,
        sidebarCollapsed: mergedPrefs.sidebarCollapsed,
        sidebarWidth: clampSidebarWidth(mergedPrefs.sidebarWidth ?? 264),
        activeProvider: defaultProvider || "opencode",
      });
      get().loadHistory(get().activeProvider);
    } catch (err) {
      console.error("[init] failed", err);
      set({ ready: true, providersLoading: false });
      get().pushToast("Failed to initialize MultiAgent workspace", "error");
    }
  },

  setView: (view) => set({ view, rail: view, terminalOpen: view === "shell" }),
  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme, prefs: { ...get().prefs, theme } });
    if (hasBridge()) bridge().prefs.set({ theme });
  },
  toggleTheme: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
  setActiveProvider: (id) => {
    const { activeProvider, activeConversationMeta } = get();
    const keepRail = get().rail === "shell" ? "workspace" : get().rail;
    if (activeProvider === id) {
      set({ view: "workspace", rail: keepRail });
      return;
    }
    const provider = get().providers.find((p) => p.id === id);
    set({
      activeProvider: id,
      view: "workspace",
      rail: keepRail,
      activeConversationId: activeConversationMeta?.providerId === id ? get().activeConversationId : null,
      activeConversationMeta: activeConversationMeta?.providerId === id ? activeConversationMeta : null,
      messages: activeConversationMeta?.providerId === id ? get().messages : [],
      composerModel: provider?.models?.[0]?.id ?? "",
      composerEffort: "",
      composerMode: "",
      composerSandbox: false,
      composerApproval: "default",
      contextUsage: null,
    });
    get().loadHistory(id);
  },
  refreshProviders: async () => {
    if (!hasBridge()) return;
    set({ providersLoading: true });
    try {
      const providers = await bridge().providers.refresh();
      set({ providers, providersLoading: false });
    } catch {
      set({ providersLoading: false });
    }
  },
  detectProvider: async (id, customExecutable) => {
    if (!hasBridge()) return null;
    try {
      const status = await bridge().providers.detect(id, customExecutable);
      if (customExecutable !== undefined) {
        const prefs = await bridge().prefs.get();
        set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
      }
      set({ providers: get().providers.map((p) => (p.id === id ? status : p)) });
      get().loadHistory(id, true);
      return status;
    } catch {
      return null;
    }
  },
  loadHistory: async (providerId, fresh = false) => {
    if (!hasBridge()) return;
    if (!fresh && get().conversations[providerId] && !get().loadingHistory[providerId]) return;
    set({ loadingHistory: { ...get().loadingHistory, [providerId]: true } });
    try {
      const list: Conversation[] = await bridge().history.list(providerId, fresh);
      set({
        conversations: { ...get().conversations, [providerId]: list },
        loadingHistory: { ...get().loadingHistory, [providerId]: false },
      });
    } catch (err) {
      console.error("[history] load failed", err);
      set({ loadingHistory: { ...get().loadingHistory, [providerId]: false } });
    }
  },
  setActiveProject: (id) => {
    const prev = get().projects.find((p) => p.id === get().activeProjectId);
    const next = get().projects.find((p) => p.id === id);
    const changed = (prev?.directory ?? "") !== (next?.directory ?? "");
    set({ activeProjectId: id, ...(changed ? { diffTarget: null, selectedEditFile: null } : {}) });
    if (hasBridge()) bridge().prefs.set({ activeProjectId: id });
  },
  saveProject: async (input) => {
    if (!hasBridge()) return null;
    try {
      const project = await bridge().projects.upsert(input);
      await get().refreshProjects();
      const activeId = get().activeProjectId ?? project.id;
      if (activeId !== get().activeProjectId) get().setActiveProject(project.id);
      get().pushToast(`Project "${project.name}" saved`, "success");
      return project;
    } catch {
      get().pushToast("Could not save project", "error");
      return null;
    }
  },
  removeProject: async (id) => {
    if (!hasBridge()) return;
    await bridge().projects.delete(id);
    await get().refreshProjects();
    if (get().activeProjectId === id) get().setActiveProject(get().projects[0]?.id ?? null);
  },
  refreshProjects: async () => {
    if (!hasBridge()) return;
    const projects = await bridge().projects.list();
    set({ projects });
  },
  openConversation: async (conv) => {
    if (!hasBridge()) return;
    const b = bridge();
    set({
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      activeProvider: conv.providerId,
      activeConversationId: conv.id,
      activeConversationMeta: conv,
      messages: [],
      messagesLoading: true,
      contextUsage: null,
    });
    try {
      const messages: Message[] = await b.history.messages({
        providerId: conv.providerId,
        nativeId: conv.nativeId || conv.id,
        conversationId: conv.id,
      });
      // ignore stale response
      if (get().activeConversationId === conv.id) {
        set({ messages, messagesLoading: false });
      }
    } catch {
      set({ messagesLoading: false });
      get().pushToast("Failed to load conversation messages", "error");
    }
  },
  newConversation: () => {
    const provider = get().activeProvider;
    const def = get().providers.find((p) => p.id === provider);
    set({
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      activeConversationId: null,
      activeConversationMeta: null,
      messages: [],
      composerModel: def?.models?.[0]?.id ?? "",
      composerEffort: "",
      composerMode: "",
      composerSandbox: false,
      composerApproval: "default",
      contextUsage: null,
      composerFocusNonce: get().composerFocusNonce + 1,
    });
  },
  toggleFavorite: async (conv) => {
    if (!hasBridge()) return;
    const next = !conv.favorite;
    const prefs = await bridge().prefs.set({ favorites: { ...get().prefs.favorites, [conv.id]: next } });
    set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
    const list = get().conversations[conv.providerId]?.map((c) => (c.id === conv.id ? { ...c, favorite: next } : c));
    set({
      conversations: { ...get().conversations, [conv.providerId]: list },
      activeConversationMeta: get().activeConversationMeta?.id === conv.id ? { ...get().activeConversationMeta!, favorite: next } : get().activeConversationMeta,
    });
  },
  toggleArchive: async (conv) => {
    if (!hasBridge()) return;
    const next = !conv.archived;
    const prefs = await bridge().prefs.set({ archived: { ...get().prefs.archived, [conv.id]: next } });
    set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
    const list = get().conversations[conv.providerId]?.map((c) => (c.id === conv.id ? { ...c, archived: next } : c));
    set({
      conversations: { ...get().conversations, [conv.providerId]: list },
      activeConversationMeta: get().activeConversationMeta?.id === conv.id ? { ...get().activeConversationMeta!, archived: next } : get().activeConversationMeta,
    });
  },
  renameConversation: async (conv, title) => {
    if (!hasBridge()) return false;
    const clean = (title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!clean) return false;
    const map = { ...(get().prefs.conversationTitles ?? {}), [conv.id]: clean };
    try {
      const prefs = await bridge().prefs.set({ conversationTitles: map });
      set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
    } catch {
      return false;
    }
    const list = get().conversations[conv.providerId]?.map((c) => (c.id === conv.id ? { ...c, title: clean } : c));
    set({
      conversations: { ...get().conversations, [conv.providerId]: list },
      activeConversationMeta: get().activeConversationMeta?.id === conv.id ? { ...get().activeConversationMeta!, title: clean } : get().activeConversationMeta,
    });
    return true;
  },
  deleteConversations: async (convs) => {
    if (!hasBridge() || !convs.length) return 0;
    const b = bridge();
    const isLocal = (c: Conversation) => c.source === "local" || c.id.startsWith("local:");
    const removedIds = new Set(convs.map((c) => c.id));
    try {
      for (const c of convs) {
        if (isLocal(c)) await b.local.delete(c.id);
      }
      const hiddenIds = convs.filter((c) => !isLocal(c)).map((c) => c.id);
      if (hiddenIds.length) {
        const hidden = { ...(get().prefs.hiddenConversations ?? {}) };
        for (const id of hiddenIds) hidden[id] = true;
        const prefs = await b.prefs.set({ hiddenConversations: hidden });
        set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
      }
    } catch {
      return 0;
    }
    const nextConversations: AppState["conversations"] = {};
    for (const [prov, list] of Object.entries(get().conversations)) {
      if (list) nextConversations[prov as ProviderId] = list.filter((c) => !removedIds.has(c.id));
    }
    const activeRemoved = Boolean(get().activeConversationId && removedIds.has(get().activeConversationId as string));
    set({ conversations: nextConversations });
    if (activeRemoved) {
      set({ activeConversationId: null, activeConversationMeta: null, messages: [] });
      get().newConversation();
    }
    return convs.length;
  },
  setProjectAlias: async (key, alias) => {
    if (!hasBridge()) return false;
    const clean = (alias ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!clean) return false;
    const map = { ...(get().prefs.projectAliases ?? {}), [key]: clean };
    try {
      const prefs = await bridge().prefs.set({ projectAliases: map });
      set({ prefs: { ...DEFAULT_PREFS, ...prefs } });
    } catch {
      return false;
    }
    return true;
  },
  deleteLocal: async (conv) => {
    if (!hasBridge() || conv.source !== "local") return;
    await bridge().local.delete(conv.id);
    const list = get().conversations[conv.providerId]?.filter((c) => c.id !== conv.id);
    set({ conversations: { ...get().conversations, [conv.providerId]: list } });
    if (get().activeConversationId === conv.id) get().newConversation();
    get().pushToast("Conversation deleted from workspace", "info");
  },

  sendMessage: async (text, files = []) => {
    if (!hasBridge()) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const state = get();
    const b = bridge();
    const providerId = state.activeProvider;
    const provider = state.providers.find((p) => p.id === providerId);
    if (!provider) return;
    if (!provider.installed) {
      state.pushToast(`${provider.name} is not installed. Configure it in the Providers dashboard.`, "error");
      return;
    }
    const project = state.projects.find((p) => p.id === state.activeProjectId);
    // A conversation that already belongs to a provider project (OpenCode worktree, Codex cwd, …)
    // continues inside that project directory; brand-new chats use the active workspace project.
    const cwd = state.activeConversationMeta?.projectPath || project?.directory || state.home || "";
    let convEntry: Conversation | null = state.activeConversationMeta;

    // Imported historical sessions are read-only unless the provider supports safe continuation.
    if (convEntry && convEntry.source === "imported") {
      if (!convEntry.resumable || !provider.capabilities.resume) {
        state.pushToast("This imported conversation is read-only — this provider does not support resuming sessions.", "error");
        return;
      }
      // Fork into a local continuation anchored to the provider's native session id.
      const now = Date.now();
      const priorMessages: Message[] = convEntry.nativeId && providerId === "opencode"
        ? []
        : state.messages.length
          ? state.messages
          : await b.history.messages({ providerId, nativeId: convEntry.nativeId, conversationId: convEntry.id });
      const local: LocalConversation = {
        id: `local:${uid("c")}`,
        providerId,
        nativeId: convEntry.nativeId,
        title: convEntry.title,
        projectPath: convEntry.projectPath || cwd,
        model: state.composerModel || convEntry.model,
        messages: priorMessages,
        createdAt: now,
        updatedAt: now,
        tokens: convEntry.tokens,
      };
      convEntry = localToConversation(local);
    }

    if (!convEntry) {
      const local = newLocalConversation(providerId, cwd, state.composerModel || null);
      convEntry = localToConversation(local);
    }
    if (convEntry.source !== "local" || !convEntry.local) return;
    const local = convEntry.local;

    // If continuing a native session, do not replay historical messages as fresh prompt.
    const now = Date.now();
    const requestedModel = state.composerModel || null;
    const userMessage: Message = { id: uid("m"), role: "user", content: trimmed, createdAt: now };
    const assistantMessage: Message = { id: uid("m"), role: "assistant", content: "", createdAt: now + 1, model: requestedModel ?? undefined };
    local.messages = [...local.messages, userMessage, assistantMessage];
    local.updatedAt = now;
    local.model = requestedModel ?? local.model;
    if (local.title === "New conversation") {
      local.title = truncate(trimmed.replace(/\s+/g, " "), 72);
      local.projectPath = local.projectPath || cwd;
    }
    convEntry = { ...localToConversation(local), local: { ...local, messages: [...local.messages] } };

    const list = (state.conversations[providerId] ?? []).filter((c) => c.id !== convEntry!.id);
    const newList = [convEntry, ...list].sort((a, b) => b.updatedAt - a.updatedAt);
    set({
      conversations: { ...state.conversations, [providerId]: newList },
      activeConversationId: convEntry.id,
      activeConversationMeta: convEntry,
      messages: local.messages,
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      activeRunId: null,
      contextUsage: null,
    });
    await b.local.save(local);

    const options: RunOptions = {
      cwd,
      model: state.composerModel || undefined,
      effort: state.composerEffort || undefined,
      mode: state.composerMode || undefined,
      sandbox: state.composerSandbox || undefined,
      approval: state.composerApproval !== "default" ? state.composerApproval : undefined,
      resumeSessionId: local.nativeId || undefined,
      files: files.length ? files : undefined,
    };
    const res = await b.run.start({
      providerId,
      prompt: trimmed,
      options,
      executable: provider.resolvedPath ?? undefined,
    });
    if ("error" in res) {
      assistantMessage.content = `⚠ ${res.error}`;
      local.messages = local.messages.map((m) => (m.id === assistantMessage.id ? assistantMessage : m));
      set({ messages: get().messages.map((m) => (m.id === assistantMessage.id ? assistantMessage : m)) });
      get().pushToast(res.error, "error");
      get().persistLocal(local);
      return;
    }
    runMeta.set(res.runId, {
      providerId,
      conversationId: convEntry.id,
      assistantMessageId: assistantMessage.id,
      startedAt: Date.now(),
    });
    set({
      activeRunId: res.runId,
      running: [
        ...get().running,
        { runId: res.runId, providerId, conversationId: convEntry.id, startedAt: Date.now(), label: truncate(trimmed, 60) },
      ],
    });
  },

  stopActiveRun: () => {
    if (!hasBridge()) return;
    const { running, activeConversationId, compare } = get();
    const b = bridge();
    if (compare.open) {
      for (const r of running) {
        if (runMeta.get(r.runId)?.compareIndex !== undefined) b.run.cancel(r.runId);
      }
      return;
    }
    for (const r of running) {
      if (r.conversationId === activeConversationId) b.run.cancel(r.runId);
    }
  },

  setComposer: (patch) => {
    const next: Partial<AppState> = {};
    if (patch.model !== undefined) next.composerModel = patch.model;
    if (patch.effort !== undefined) next.composerEffort = patch.effort;
    if (patch.mode !== undefined) next.composerMode = patch.mode;
    if (patch.sandbox !== undefined) next.composerSandbox = patch.sandbox;
    if (patch.approval !== undefined) next.composerApproval = patch.approval;
    set(next);
  },
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    set({ sidebarCollapsed: next });
    if (hasBridge()) bridge().prefs.set({ sidebarCollapsed: next });
  },
  setSidebarWidth: (width, persist = true) => {
    const next = clampSidebarWidth(width);
    set({ sidebarWidth: next, prefs: { ...get().prefs, sidebarWidth: next } });
    if (persist && hasBridge()) bridge().prefs.set({ sidebarWidth: next });
  },
  toggleRightPanel: () => set({ rightPanelOpen: !get().rightPanelOpen }),
  toggleTerminal: (open) => {
    if (open !== undefined) {
      set({ view: open ? "shell" : "workspace", rail: open ? "shell" : "workspace", terminalOpen: open });
    } else {
      const next = get().view !== "shell";
      set({ view: next ? "shell" : "workspace", rail: next ? "shell" : "workspace", terminalOpen: next });
    }
  },
  launchTerminal: (opts) => {
    const provider = opts.providerId ? get().providers.find((p) => p.id === opts.providerId) : null;
    const project = get().projects.find((p) => p.id === get().activeProjectId);
    const cwd = opts.cwd || project?.directory || get().activeConversationMeta?.projectPath || get().home;
    const id = uid("term");
    const tab: TerminalTab = {
      id,
      title:
        opts.title ||
        (opts.kind === "agent"
          ? `${provider?.name ?? "Agent"} CLI`
          : get().terminalTabs.filter((t) => t.kind === "shell").length === 0
            ? `zsh · ${project?.name ?? "workspace"}`
            : `zsh · shell-${get().terminalTabs.filter((t) => t.kind === "shell").length + 1}`),
      kind: opts.kind,
      providerId: opts.providerId,
      command: opts.command || (opts.kind === "agent" ? (provider?.resolvedPath ?? undefined) : undefined),
      args: opts.args,
      cwd,
      started: false,
      startedAt: Date.now(),
      bootstrap: opts.bootstrap,
    };
    set({ terminalTabs: [...get().terminalTabs, tab], activeTerminalId: id, terminalOpen: true, view: "shell", rail: "shell" });
  },
  markTerminalStarted: (id, meta) => {
    set({
      terminalTabs: get().terminalTabs.map((t) =>
        t.id === id ? { ...t, started: true, startedAt: t.startedAt ?? Date.now(), pid: meta?.pid ?? t.pid, shell: meta?.shell ?? t.shell } : t,
      ),
    });
  },
  markTerminalExited: (id, code) => {
    set({ terminalTabs: get().terminalTabs.map((t) => (t.id === id ? { ...t, exited: true, exitCode: code ?? 0 } : t)) });
  },
  setActiveTerminal: (id) => set({ activeTerminalId: id }),
  closeTerminalTab: (id) => {
    if (hasBridge()) bridge().terminal.kill(id);
    const tabs = get().terminalTabs;
    const idx = tabs.findIndex((t) => t.id === id);
    const remaining = tabs.filter((t) => t.id !== id);
    let nextActive = get().activeTerminalId;
    if (nextActive === id) {
      const next = remaining[Math.min(idx, remaining.length - 1)];
      nextActive = next?.id ?? null;
    }
    set({ terminalTabs: remaining, activeTerminalId: nextActive });
  },
  setTerminalHeight: (h) => set({ terminalHeight: h }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setWorkspaceTab: (tab) => set({ workspaceTab: tab }),
  setSelectedEditFile: (file) => set({ selectedEditFile: file }),
  setRightTab: (tab) => set({ rightTab: tab }),
  setGitDraft: (directory, text) => set({ gitDrafts: { ...get().gitDrafts, [directory]: text } }),
  setDiffViewMode: (mode) => set({ diffViewMode: mode }),
  setDiffTarget: (target) => set({ diffTarget: target }),
  openGitDiff: (target) =>
    set({
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      workspaceTab: "diff",
      diffTarget: { ...target, nonce: Date.now() + Math.random() },
    }),
  openCodeFile: (file) =>
    set({
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      workspaceTab: "edit",
      selectedEditFile: file,
    }),
  setAddCliOpen: (open) => set({ addCliOpen: open }),
  addCustomProvider: async (args) => {
    if (!hasBridge()) return null;
    try {
      const res = await bridge().providers.addCustom(args);
      if (!res || res.error) {
        get().pushToast(res?.error ?? "Could not register provider", "error");
        return null;
      }
      const [providers, prefs] = await Promise.all([bridge().providers.list(), bridge().prefs.get()]);
      set({ providers, prefs: { ...DEFAULT_PREFS, ...prefs }, addCliOpen: false });
      get().loadHistory(res.status.id as ProviderId, true);
      get().pushToast(`${res.status.name} registered${res.status.installed ? " and detected" : " — executable not found yet"}`, res.status.installed ? "success" : "info");
      return res.status;
    } catch (err: any) {
      get().pushToast(`Failed to register provider: ${err?.message ?? err}`, "error");
      return null;
    }
  },
  removeCustomProvider: async (id) => {
    if (!hasBridge()) return;
    await bridge().providers.removeCustom(id);
    const providers = await bridge().providers.list();
    set({ providers });
    if (get().activeProvider === id) {
      set({ activeProvider: "opencode", view: "workspace", rail: "workspace", activeConversationId: null, activeConversationMeta: null, messages: [] });
    }
    get().pushToast("Custom provider removed", "info");
  },
  pushToast: (message, kind = "info") => {
    const id = uid("toast");
    set({ toasts: [...get().toasts, { id, message, kind }] });
    setTimeout(() => get().dismissToast(id), 4200);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  openCompare: (prompt) => {
    const current = get().activeProvider;
    const others = get().providers.filter((p) => p.installed).map((p) => p.id);
    const slots: CompareSlot[] = (others.length ? others : [current]).map((id) => {
      const p = get().providers.find((x) => x.id === id);
      return { providerId: id, model: p?.models?.[0]?.id ?? "", status: "queued" as const, content: "", reasoning: "", toolCalls: [] };
    });
    set({ compare: { open: true, prompt, slots } });
  },
  closeCompare: () => {
    const { running } = get();
    for (const r of running) {
      if (runMeta.get(r.runId)?.compareIndex !== undefined) bridge().run.cancel(r.runId);
    }
    set({ compare: { open: false, prompt: "", slots: [] } });
  },
  launchCompare: async (prompt, selections) => {
    if (!hasBridge()) return;
    const b = bridge();
    const project = get().projects.find((p) => p.id === get().activeProjectId);
    const cwd = project?.directory || get().activeConversationMeta?.projectPath || get().home || "";
    const slots: CompareSlot[] = selections.map((s) => ({
      providerId: s.providerId,
      model: s.model,
      status: "running" as const,
      content: "",
      reasoning: "",
      toolCalls: [],
      startedAt: Date.now(),
    }));
    set({ compare: { open: true, prompt, slots } });
    for (let i = 0; i < selections.length; i++) {
      const sel = selections[i];
      const provider = get().providers.find((p) => p.id === sel.providerId);
      if (!provider) continue;
      const res = await b.run.start({
        providerId: sel.providerId,
        prompt,
        options: { cwd, model: sel.model || undefined },
        executable: provider.resolvedPath ?? undefined,
      });
      if ("error" in res) {
        const next = get().compare.slots.map((s, idx) => (idx === i ? { ...s, status: "error" as const, error: res.error } : s));
        set({ compare: { ...get().compare, slots: next } });
        continue;
      }
      runMeta.set(res.runId, { providerId: sel.providerId, compareIndex: i, startedAt: Date.now() });
      set({
        running: [...get().running, { runId: res.runId, providerId: sel.providerId, startedAt: Date.now(), label: `Compare · ${provider.name}` }],
      });
    }
  },
  openHandoff: () => {
    const state = get();
    const provider = state.providers.find((p) => p.id === state.activeProvider);
    const candidates = state.providers.filter((p) => p.installed && p.id !== state.activeProvider);
    set({
      handoff: {
        open: true,
        targetProvider: candidates[0]?.id ?? null,
        instruction: "",
        sourceProvider: state.activeProvider,
        sourceTitle: state.activeConversationMeta?.title || `${provider?.name ?? "Agent"} conversation`,
      },
    });
  },
  closeHandoff: () => set({ handoff: { ...get().handoff, open: false } }),
  setHandoffTarget: (providerId) => set({ handoff: { ...get().handoff, targetProvider: providerId } }),
  setHandoffInstruction: (text) => set({ handoff: { ...get().handoff, instruction: text } }),
  runHandoff: async () => {
    const { handoff, messages, activeProvider, activeConversationMeta } = get();
    if (!handoff.targetProvider) return;
    const project = get().projects.find((p) => p.id === get().activeProjectId);
    const directory = project?.directory || activeConversationMeta?.projectPath || "";
    const transcript = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-24)
      .map((m) => `### ${m.role === "user" ? "User" : "Assistant"}\n${truncate(m.content, 2200)}`)
      .join("\n\n");
    const sourceName = get().providers.find((p) => p.id === activeProvider)?.name ?? activeProvider;
    const targetName = get().providers.find((p) => p.id === handoff.targetProvider)?.name ?? handoff.targetProvider;
    const prompt = [
      `You are continuing work started with another AI agent (${sourceName}). Explicit context is provided below — you do not share session memory with ${sourceName}.`,
      `Project directory: ${directory || "(none selected)"}`,
      `Conversation: ${handoff.sourceTitle}`,
      "",
      "## Prior conversation transcript",
      transcript || "(no messages yet — this is a fresh handoff)",
      "",
      "## Your task",
      handoff.instruction.trim() || "Review the work above and continue from where the previous agent left off. Inspect the files changed so far, identify gaps, and finish the task.",
    ].join("\n");
    set({ handoff: { ...handoff, open: false } });

    // Switch to target provider and begin a new local conversation with this prompt.
    const provider = get().providers.find((p) => p.id === handoff.targetProvider);
    if (!provider) return;
    const target = handoff.targetProvider;
    const cwd = directory || get().home || "";
    set({
      activeProvider: target,
      view: "workspace",
      rail: get().rail === "shell" ? "workspace" : get().rail,
      activeConversationId: null,
      activeConversationMeta: null,
      messages: [],
      composerModel: provider.models?.[0]?.id ?? "",
      composerEffort: "",
      composerMode: "",
      composerSandbox: false,
      composerApproval: "default",
      contextUsage: null,
    });
    await get().loadHistory(target);
    await get().sendMessage(prompt);
    get().pushToast(`Context handed off to ${targetName}`, "success");
  },

  persistLocal: (local: LocalConversation) => {
    if (!hasBridge()) return;
    bridge().local.save(local);
  },

  handleRunEvent: (event) => {
    const meta = runMeta.get(event.runId);
    if (!meta) return;
    const state = get();
    if (event.type === "start" || event.type === "stderr" || event.type === "error" || event.type === "exit") {
      const line =
        event.type === "start"
          ? `▶ ${event.text ?? "started"}`
          : event.type === "exit"
            ? `■ process exited (code ${event.code ?? 0})`
            : event.type === "error"
              ? `⚠ ${event.text ?? "error"}`
              : event.text ?? "";
      if (line) {
        set({ runLogs: [...get().runLogs.slice(-160), { at: Date.now(), providerId: meta.providerId, line }] });
      }
    }

    if (event.sessionId) {
      if (meta.conversationId) state.updateConversationNativeId(meta.conversationId, event.sessionId);
      if (meta.compareIndex !== undefined) {
        const slots = state.compare.slots.map((s, i) => (i === meta.compareIndex ? { ...s, sessionId: event.sessionId } : s));
        set({ compare: { ...state.compare, slots } });
      }
    }

    if (meta.compareIndex !== undefined) {
      state.applyCompareEvent(meta, event);
    } else if (meta.conversationId) {
      state.applyEventToMessage(meta, event);
    }

    if (event.type === "exit") {
      runMeta.delete(event.runId);
      if (!meta.compareIndex && meta.conversationId) {
        const conv = get().conversations[meta.providerId]?.find((c) => c.id === meta.conversationId);
        if (conv && (conv as any).local) bridge().local.save((conv as any).local);
      }
      set({
        running: get().running.filter((r) => r.runId !== event.runId),
        activeRunId: get().activeRunId === event.runId ? null : get().activeRunId,
      });
    } else if (!meta.compareIndex && meta.conversationId && event.type === "result") {
      const conv = get().conversations[meta.providerId]?.find((c) => c.id === meta.conversationId);
      if (conv && (conv as any).local) bridge().local.save((conv as any).local);
    }
  },

  applyEventToMessage: (meta, event) => {
    const state = get();
    const convs = state.conversations[meta.providerId] ?? [];
    const conv = convs.find((c) => c.id === meta.conversationId);
    if (!conv || !(conv as any).local) return;
    const local: LocalConversation = { ...(conv as any).local };
    const msgs = local.messages.map((m) => ({ ...m, toolCalls: m.toolCalls ? [...m.toolCalls] : undefined }));
    const idx = msgs.findIndex((m) => m.id === meta.assistantMessageId);
    if (idx < 0) return;
    const msg = msgs[idx];
    const isActive = state.activeConversationId === meta.conversationId;

    switch (event.type) {
      case "start":
      case "status":
        if (event.tokens && msg) msg.tokens = { ...msg.tokens, ...event.tokens };
        if (event.tokens) {
          set({ contextUsage: { input: (msg.tokens?.input ?? 0) + (msg.tokens?.cacheRead ?? 0), output: msg.tokens?.output ?? 0 } });
        }
        break;
      case "delta":
        msg.content += event.text ?? "";
        break;
      case "reasoning":
        msg.reasoning = (msg.reasoning ?? "") + (event.text ?? "");
        break;
      case "tool": {
        const tool = event.tool!;
        msg.toolCalls = msg.toolCalls ?? [];
        const existing = msg.toolCalls.findIndex((t) => t.id === tool.id);
        if (existing >= 0) msg.toolCalls[existing] = { ...msg.toolCalls[existing], ...tool };
        else msg.toolCalls.push(tool);
        break;
      }
      case "result": {
        if (event.text) {
          if (!msg.content || event.text.startsWith(msg.content)) msg.content = event.text;
          else if (msg.content !== event.text && event.text.length > msg.content.length) msg.content = event.text;
        }
        if (event.tokens) msg.tokens = { ...msg.tokens, ...event.tokens };
        if (event.tokens) {
          set({ contextUsage: { input: (msg.tokens?.input ?? 0) + (msg.tokens?.cacheRead ?? 0), output: msg.tokens?.output ?? 0 } });
        }
        break;
      }
      case "error": {
        const errText = event.text ?? "Unknown provider error";
        msg.content = msg.content ? `${msg.content}\n\n> ⚠ ${errText}` : `⚠ ${errText}`;
        get().pushToast(errText, "error");
        break;
      }
      case "exit": {
        if (!msg.content && !msg.toolCalls?.length) msg.content = event.code === 0 ? "(no output)" : "⚠ Process exited without output";
        msg.toolCalls = msg.toolCalls?.map((t) => (t.status === "running" || t.status === "pending" ? { ...t, status: t.status === "running" ? "completed" : t.status } : t));
        local.updatedAt = Date.now();
        break;
      }
    }

    if (event.type === "result" && event.tokens) local.tokens = { ...local.tokens, ...event.tokens };
    if (msg.content && msg.content.length > 0) local.title = local.title === "New conversation" ? truncate(msg.content, 72) : local.title;
    local.messages = msgs;
    const updatedConv = { ...localToConversation(local), favorite: conv.favorite, archived: conv.archived, local };
    updatedConv.updatedAt = event.type === "exit" || event.type === "result" ? Date.now() : conv.updatedAt;
    updatedConv.preview = msgs.filter((m) => m.role === "assistant" && m.content).slice(-1)[0]?.content?.slice(0, 120) ?? conv.preview;
    const newList = [updatedConv, ...convs.filter((c) => c.id !== conv.id)].sort((a, b) => b.updatedAt - a.updatedAt);
    set({
      conversations: { ...state.conversations, [meta.providerId]: newList },
      activeConversationMeta: isActive ? updatedConv : state.activeConversationMeta,
      messages: isActive ? msgs : state.messages,
    });
  },

  applyCompareEvent: (meta, event) => {
    const state = get();
    const i = meta.compareIndex!;
    if (i === undefined) return;
    const slots = state.compare.slots.map((s, idx) => {
      if (idx !== i) return s;
      const slot = { ...s, toolCalls: [...s.toolCalls] };
      switch (event.type) {
        case "delta":
          slot.content += event.text ?? "";
          break;
        case "reasoning":
          slot.reasoning += event.text ?? "";
          break;
        case "tool": {
          const tool = event.tool!;
          const tIdx = slot.toolCalls.findIndex((t) => t.id === tool.id);
          if (tIdx >= 0) slot.toolCalls[tIdx] = { ...slot.toolCalls[tIdx], ...tool };
          else slot.toolCalls.push(tool);
          break;
        }
        case "result":
          if (event.text && (!slot.content || event.text.startsWith(slot.content))) slot.content = event.text;
          if (event.tokens) slot.tokens = event.tokens;
          break;
        case "error":
          slot.status = "error";
          slot.error = event.text;
          break;
        case "status":
          if (event.tokens) slot.tokens = { ...slot.tokens, ...event.tokens };
          break;
        case "exit":
          if (slot.status === "running") slot.status = slot.error ? "error" : "done";
          slot.durationMs = Date.now() - (slot.startedAt ?? Date.now());
          if (!slot.content && !slot.error) slot.content = "(no output)";
          break;
      }
      return slot;
    });
    set({ compare: { ...state.compare, slots } });
  },

  updateConversationNativeId: (conversationId, nativeId) => {
    const state = get();
    const providerId = state.activeProvider;
    // Search across all providers to be safe.
    for (const pid of Object.keys(state.conversations) as ProviderId[]) {
      const list = state.conversations[pid];
      if (!list) continue;
      const idx = list.findIndex((c) => c.id === conversationId);
      if (idx >= 0) {
        const conv = list[idx];
        const local = (conv as any).local as LocalConversation | undefined;
        if (local) {
          local.nativeId = nativeId;
          const updated = { ...localToConversation(local), favorite: conv.favorite, archived: conv.archived, local };
          const newList = [...list];
          newList[idx] = updated;
          set({
            conversations: { ...state.conversations, [pid]: newList },
            activeConversationMeta: state.activeConversationId === conversationId ? updated : state.activeConversationMeta,
          });
          if (hasBridge()) bridge().local.save(local);
        }
        return;
      }
    }
    void providerId;
  },
} as AppState & Record<string, any>));

export const useActiveProvider = () => useApp((s) => s.providers.find((p) => p.id === s.activeProvider) ?? null);
export const useActiveProject = () => useApp((s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null);
export const useActiveConversationRunning = () =>
  useApp((s) => {
    if (s.compare.open) return s.running.length > 0;
    return s.running.some((r) => r.conversationId === s.activeConversationId);
  });
export const providerDisplayName = (providers: ProviderStatus[], id: ProviderId) => providers.find((p) => p.id === id)?.name ?? id;
export const copyableConversationTitle = (conv: Conversation | null, messages: Message[]) =>
  conv?.title || basename(conv?.projectPath) || (messages.find((m) => m.role === "user")?.content.slice(0, 40) ?? "Conversation");
