import { contextBridge, ipcRenderer } from "electron";

const api = {
  app: {
    info: () => ipcRenderer.invoke("app:info"),
    exportData: (data: string) => ipcRenderer.invoke("app:exportData", data),
    shellInfo: () => ipcRenderer.invoke("app:shellInfo"),
  },
  providers: {
    list: () => ipcRenderer.invoke("providers:list"),
    detect: (id: string, customExecutable?: string) => ipcRenderer.invoke("providers:detect", id, customExecutable),
    logs: (id: string) => ipcRenderer.invoke("providers:logs", id),
    openConfig: (id: string) => ipcRenderer.invoke("providers:openConfig", id),
    openDocs: (id: string) => ipcRenderer.invoke("providers:openDocs", id),
    refresh: () => ipcRenderer.invoke("statuses:refresh"),
    addCustom: (args: { name: string; executable: string; historyPath?: string }) => ipcRenderer.invoke("providers:addCustom", args),
    removeCustom: (id: string) => ipcRenderer.invoke("providers:removeCustom", id),
  },
  history: {
    list: (providerId: string, fresh = false) => ipcRenderer.invoke("history:list", { providerId, fresh }),
    all: (fresh = false) => ipcRenderer.invoke("history:all", fresh),
    messages: (args: { providerId: string; nativeId: string; conversationId?: string; fresh?: boolean }) =>
      ipcRenderer.invoke("history:messages", args),
    search: (args: { query: string; providers?: string[] }) => ipcRenderer.invoke("history:search", args),
    invalidate: (providerId?: string) => ipcRenderer.invoke("history:invalidate", providerId),
  },
  local: {
    save: (conv: any) => ipcRenderer.invoke("local:save", conv),
    delete: (id: string) => ipcRenderer.invoke("local:delete", id),
  },
  prefs: {
    get: () => ipcRenderer.invoke("prefs:get"),
    set: (patch: any) => ipcRenderer.invoke("prefs:set", patch),
  },
  projects: {
    list: () => ipcRenderer.invoke("projects:list"),
    upsert: (input: any) => ipcRenderer.invoke("projects:upsert", input),
    delete: (id: string) => ipcRenderer.invoke("projects:delete", id),
    git: (directory: string) => ipcRenderer.invoke("projects:git", directory),
    diff: (directory: string) => ipcRenderer.invoke("projects:diff", directory),
    gitState: (directory: string) => ipcRenderer.invoke("projects:gitState", directory),
    gitStage: (directory: string, paths: string[] = []) => ipcRenderer.invoke("projects:gitStage", directory, paths),
    gitUnstage: (directory: string, paths: string[] = []) => ipcRenderer.invoke("projects:gitUnstage", directory, paths),
    gitDiscard: (directory: string, files: { path: string; untracked?: boolean }[]) => ipcRenderer.invoke("projects:gitDiscard", directory, files),
    gitCommit: (directory: string, message: string) => ipcRenderer.invoke("projects:gitCommit", directory, message),
    scripts: (directory: string) => ipcRenderer.invoke("projects:scripts", directory),
  },
  files: {
    read: (args: { projectDir: string; path: string }) => ipcRenderer.invoke("files:read", args),
    write: (args: { projectDir: string; path: string; content: string }) => ipcRenderer.invoke("files:write", args),
    exists: (args: { projectDir: string; path: string }) => ipcRenderer.invoke("files:exists", args),
    tree: (directory: string) => ipcRenderer.invoke("files:tree", directory),
    search: (directory: string, query: string) => ipcRenderer.invoke("files:search", directory, query),
  },
  run: {
    start: (args: { providerId: string; prompt: string; options: any; executable?: string }) =>
      ipcRenderer.invoke("run:start", args),
    cancel: (runId: string) => ipcRenderer.invoke("run:cancel", runId),
    list: () => ipcRenderer.invoke("run:list"),
    onEvent: (cb: (event: any) => void) => {
      const listener = (_e: unknown, event: any) => cb(event);
      ipcRenderer.on("run:event", listener);
      return () => ipcRenderer.removeListener("run:event", listener);
    },
  },
  terminal: {
    create: (args: any) => ipcRenderer.invoke("terminal:create", args),
    write: (id: string, data: string) => ipcRenderer.invoke("terminal:write", id, data),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.invoke("terminal:resize", id, cols, rows),
    kill: (id: string) => ipcRenderer.invoke("terminal:kill", id),
    list: () => ipcRenderer.invoke("terminal:list"),
    onData: (cb: (payload: { id: string; data: string }) => void) => {
      const listener = (_e: unknown, payload: { id: string; data: string }) => cb(payload);
      ipcRenderer.on("terminal:data", listener);
      return () => ipcRenderer.removeListener("terminal:data", listener);
    },
    onExit: (cb: (payload: { id: string; code: number }) => void) => {
      const listener = (_e: unknown, payload: { id: string; code: number }) => cb(payload);
      ipcRenderer.on("terminal:exit", listener);
      return () => ipcRenderer.removeListener("terminal:exit", listener);
    },
  },
  dialog: {
    pickDirectory: () => ipcRenderer.invoke("dialog:pickDirectory"),
    pickFiles: () => ipcRenderer.invoke("dialog:pickFiles"),
  },
  shell: {
    openPath: (p: string) => ipcRenderer.invoke("shell:openPath", p),
    showInFolder: (p: string) => ipcRenderer.invoke("shell:showInFolder", p),
    openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
  },
  clipboard: {
    write: (text: string) => ipcRenderer.invoke("clipboard:write", text),
  },
};

contextBridge.exposeInMainWorld("multiagent", api);

export type MultiagentBridge = typeof api;
