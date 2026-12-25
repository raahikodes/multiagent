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
  git: {
    state: (directory: string) => ipcRenderer.invoke("git:state", directory),
    diff: (directory: string, options: any = {}) => ipcRenderer.invoke("git:diff", directory, options),
    stage: (directory: string, paths: string[] = []) => ipcRenderer.invoke("git:stage", directory, paths),
    unstage: (directory: string, paths: string[] = []) => ipcRenderer.invoke("git:unstage", directory, paths),
    stageHunk: (directory: string, filePath: string, hunkIndex: number) => ipcRenderer.invoke("git:stageHunk", directory, filePath, hunkIndex),
    unstageHunk: (directory: string, filePath: string, hunkIndex: number) => ipcRenderer.invoke("git:unstageHunk", directory, filePath, hunkIndex),
    discard: (directory: string, files: { path: string; untracked?: boolean }[]) => ipcRenderer.invoke("git:discard", directory, files),
    discardAll: (directory: string, includeUntracked = true) => ipcRenderer.invoke("git:discardAll", directory, includeUntracked),
    commit: (directory: string, message: string, opts: any = {}) => ipcRenderer.invoke("git:commit", directory, message, opts),
    init: (directory: string) => ipcRenderer.invoke("git:init", directory),
    generateMessage: (directory: string, scope: "staged" | "all" = "staged") => ipcRenderer.invoke("git:generateMessage", directory, scope),
    branches: (directory: string) => ipcRenderer.invoke("git:branches", directory),
    createBranch: (directory: string, name: string, checkout = true) => ipcRenderer.invoke("git:createBranch", directory, name, checkout),
    switchBranch: (directory: string, name: string) => ipcRenderer.invoke("git:switchBranch", directory, name),
    renameBranch: (directory: string, oldName: string, newName: string) => ipcRenderer.invoke("git:renameBranch", directory, oldName, newName),
    deleteBranch: (directory: string, name: string, force = false) => ipcRenderer.invoke("git:deleteBranch", directory, name, force),
    fetch: (directory: string, remote?: string) => ipcRenderer.invoke("git:fetch", directory, remote),
    pull: (directory: string, opts: any = {}) => ipcRenderer.invoke("git:pull", directory, opts),
    push: (directory: string, opts: any = {}) => ipcRenderer.invoke("git:push", directory, opts),
    sync: (directory: string) => ipcRenderer.invoke("git:sync", directory),
    history: (directory: string, opts: any = {}) => ipcRenderer.invoke("git:history", directory, opts),
    commitDetails: (directory: string, hash: string) => ipcRenderer.invoke("git:commitDetails", directory, hash),
    incomingOutgoing: (directory: string) => ipcRenderer.invoke("git:incomingOutgoing", directory),
    stashes: (directory: string) => ipcRenderer.invoke("git:stashes", directory),
    stashPush: (directory: string, message?: string, includeUntracked = true) => ipcRenderer.invoke("git:stashPush", directory, message, includeUntracked),
    stashApply: (directory: string, ref: string, pop = false) => ipcRenderer.invoke("git:stashApply", directory, ref, pop),
    stashDrop: (directory: string, ref: string) => ipcRenderer.invoke("git:stashDrop", directory, ref),
    tags: (directory: string) => ipcRenderer.invoke("git:tags", directory),
    remotes: (directory: string) => ipcRenderer.invoke("git:remotes", directory),
    resolveConflict: (directory: string, filePath: string, strategy: "ours" | "theirs" | "mark") => ipcRenderer.invoke("git:resolveConflict", directory, filePath, strategy),
    watch: (directory: string) => ipcRenderer.invoke("git:watch", directory),
    unwatch: () => ipcRenderer.invoke("git:unwatch"),
    onChanged: (cb: (payload: { directory: string }) => void) => {
      const listener = (_e: unknown, payload: { directory: string }) => cb(payload);
      ipcRenderer.on("git:changed", listener);
      return () => ipcRenderer.removeListener("git:changed", listener);
    },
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
