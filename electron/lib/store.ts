import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { AppStoreData, LocalConversation, Project, ProviderId } from "../../src/shared/types";

const DEFAULT_STORE: AppStoreData = {
  projects: [],
  preferences: {
    customExecutables: {},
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
  },
  localConversations: [],
  logs: [],
};

let cache: AppStoreData | null = null;

function storePath(): string {
  return path.join(app.getPath("userData"), "workspace-store.json");
}

export function loadStore(): AppStoreData {
  if (cache) return cache;
  try {
    const raw = readFileSync(storePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<AppStoreData>;
    cache = {
      ...DEFAULT_STORE,
      ...parsed,
      preferences: { ...DEFAULT_STORE.preferences, ...(parsed.preferences ?? {}) },
      projects: parsed.projects ?? [],
      localConversations: parsed.localConversations ?? [],
      logs: parsed.logs ?? [],
    };
  } catch {
    cache = structuredClone(DEFAULT_STORE);
  }
  return cache;
}

export function saveStore(data: AppStoreData): void {
  cache = data;
  const file = storePath();
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    renameSync(tmp, file);
  } catch (err) {
    console.error("[store] failed to save", err);
  }
}

export function mutateStore(fn: (data: AppStoreData) => void): AppStoreData {
  const data = loadStore();
  fn(data);
  saveStore(data);
  return data;
}

export function getPreferences() {
  return loadStore().preferences;
}

export function setPreferences(patch: Partial<AppStoreData["preferences"]>) {
  return mutateStore((d) => {
    d.preferences = { ...d.preferences, ...patch };
  }).preferences;
}

export function upsertProject(input: Partial<Project> & { name: string; directory: string }): Project {
  const now = Date.now();
  const data = loadStore();
  const existing = input.id ? data.projects.find((p) => p.id === input.id) : data.projects.find((p) => p.directory === input.directory);
  if (existing) {
    Object.assign(existing, input, { updatedAt: now });
    saveStore(data);
    return existing;
  }
  const project: Project = {
    id: input.id || `proj_${Math.random().toString(36).slice(2, 10)}`,
    name: input.name,
    directory: input.directory,
    preferredProvider: input.preferredProvider || data.preferences.defaultProvider || "opencode",
    instructions: input.instructions || "",
    vcs: input.vcs || { isRepo: false, branch: null, remote: null, dirty: false, changes: [] },
    createdAt: now,
    updatedAt: now,
  };
  data.projects.push(project);
  if (!data.preferences.activeProjectId) data.preferences.activeProjectId = project.id;
  saveStore(data);
  return project;
}

export function deleteProject(id: string) {
  mutateStore((d) => {
    d.projects = d.projects.filter((p) => p.id !== id);
    if (d.preferences.activeProjectId === id) {
      d.preferences.activeProjectId = d.projects[0]?.id ?? null;
    }
  });
}

export function saveLocalConversation(conv: LocalConversation) {
  mutateStore((d) => {
    const idx = d.localConversations.findIndex((c) => c.id === conv.id);
    if (idx >= 0) d.localConversations[idx] = conv;
    else d.localConversations.unshift(conv);
    if (d.localConversations.length > 500) d.localConversations.length = 500;
  });
}

export function deleteLocalConversation(id: string) {
  mutateStore((d) => {
    d.localConversations = d.localConversations.filter((c) => c.id !== id);
  });
}

export function appendLog(providerId: ProviderId, line: string) {
  mutateStore((d) => {
    d.logs.push({ providerId, at: Date.now(), line: line.slice(0, 500) });
    if (d.logs.length > 500) d.logs = d.logs.slice(-500);
  });
}

export function isStoreInitialized(): boolean {
  return existsSync(storePath());
}

export function exportData(): string {
  return JSON.stringify(loadStore(), null, 2);
}
