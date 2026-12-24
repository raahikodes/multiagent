import { app, BrowserWindow, dialog, ipcMain, Menu, shell, clipboard } from "electron";
import path from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { ProviderId, RunEvent, RunOptions, LocalConversation, Project } from "../src/shared/types";
import { PROVIDER_DEFS, detectProvider, getAllProviderDefs, getDef, gitInfo, gitFileDiffSummary, logFor, setCustomProviders } from "./lib/providers";
import {
  getGitState,
  getPackageScripts,
  getProjectDiff,
  gitCommit,
  gitDiscard,
  gitStage,
  gitUnstage,
  listProjectTree,
  projectFileExists,
  readProjectFile,
  searchProject,
  writeProjectFile,
} from "./lib/files";
import { spawnSync } from "node:child_process";
import {
  getMessages,
  invalidateHistory,
  listConversations,
  searchInProvider,
} from "./lib/history";
import {
  appendLog,
  deleteLocalConversation,
  deleteProject,
  loadStore,
  mutateStore,
  saveLocalConversation,
  setPreferences,
  upsertProject,
} from "./lib/store";
import { cancelRun, listActiveRuns, startRun } from "./lib/runner";
import {
  createTerminal,
  killAllTerminals,
  killTerminal,
  listTerminals,
  resizeTerminal,
  writeTerminal,
} from "./lib/terminal";
import { expandHome } from "./lib/util";

let mainWindow: BrowserWindow | null = null;

function syncDefs() {
  setCustomProviders(loadStore().preferences.customProviders ?? []);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1540,
    height: 980,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: "#F8FAFC",
    title: "MultiAgent — Unified AI Agent Workspace",
    titleBarStyle: process.platform === "darwin" ? "customButtonsOnHover" : "default",
    trafficLightPosition: { x: 14, y: 14 },
    vibrancy: undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    const index = path.join(__dirname, "..", "out", "index.html");
    mainWindow.loadFile(index);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function emitRunEvent(event: RunEvent) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("run:event", event);
  }
}

async function providerStatuses(custom?: Partial<Record<ProviderId, string>>) {
  syncDefs();
  const prefs = custom ?? loadStore().preferences.customExecutables;
  const statuses = await Promise.all(getAllProviderDefs().map((def) => detectProvider(def, prefs[def.id])));
  // Attach history counts (uses cached list where possible)
  await Promise.all(
    statuses.map(async (s) => {
      if (s.id === "cursor" || getDef(s.id).custom) {
        s.historyCount = 0;
        return;
      }
      try {
        const convs = await listConversations(s.id, loadStore().projects);
        s.historyCount = convs.length;
      } catch {
        s.historyCount = 0;
      }
    }),
  );
  return statuses;
}

function mergeLocal(providerId: ProviderId, convs: any[]) {
  const store = loadStore();
  const local = store.localConversations
    .filter((c) => c.providerId === providerId)
    .map((c) => ({
      id: c.id,
      providerId: c.providerId,
      nativeId: c.nativeId || c.id,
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
      source: "local" as const,
      local: c,
      raw: undefined,
    }));
  const favorites = store.preferences.favorites;
  const archived = store.preferences.archived;
  const merged = [...local, ...convs].map((c) => ({
    ...c,
    favorite: Boolean(favorites[c.id]),
    archived: Boolean(archived[c.id]) || c.archived,
  }));
  merged.sort((a, b) => b.updatedAt - a.updatedAt);
  return merged;
}

function registerIpc() {
  ipcMain.handle("app:info", () => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath("userData"),
    home: homedir(),
    electron: process.versions.electron,
    node: process.versions.node,
  }));

  ipcMain.handle("providers:list", async () => providerStatuses());

  ipcMain.handle("providers:detect", async (_e, id: ProviderId, customExecutable?: string) => {
    syncDefs();
    const def = getDef(id);
    if (customExecutable !== undefined) {
      setPreferences({ customExecutables: { ...loadStore().preferences.customExecutables, [id]: customExecutable } });
    }
    const status = await detectProvider(def, customExecutable ?? loadStore().preferences.customExecutables[id]);
    if (status.id !== "cursor" && !def.custom) {
      try {
        status.historyCount = (await listConversations(status.id, loadStore().projects, true)).length;
      } catch {
        status.historyCount = 0;
      }
    }
    return status;
  });

  ipcMain.handle("providers:addCustom", async (_e, args: { name: string; executable: string; historyPath?: string }) => {
    const name = (args.name || "").trim();
    const executable = (args.executable || "").trim();
    if (!name || !executable) return { error: "Provider name and CLI executable are required." };
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "provider";
    const existing = loadStore().preferences.customProviders ?? [];
    let id = `custom_${slug}`;
    let n = 2;
    while (existing.some((c) => c.id === id)) id = `custom_${slug}_${n++}`;
    const entry = { id, name, executable, historyPath: (args.historyPath || "").trim() || undefined };
    mutateStore((d) => {
      d.preferences.customProviders = [...existing, entry];
    });
    syncDefs();
    invalidateHistory();
    const status = await detectProvider(getDef(id as ProviderId), executable);
    return { status };
  });

  ipcMain.handle("providers:removeCustom", (_e, id: ProviderId) => {
    mutateStore((d) => {
      d.preferences.customProviders = (d.preferences.customProviders ?? []).filter((c) => c.id !== id);
      if (d.preferences.customExecutables) delete d.preferences.customExecutables[id];
    });
    syncDefs();
    invalidateHistory();
    return true;
  });

  ipcMain.handle("providers:logs", (_e, providerId: ProviderId) => {
    syncDefs();
    const store = loadStore();
    return {
      integration: getDef(providerId).limitations,
      logs: store.logs.filter((l) => l.providerId === providerId).slice(-120),
    };
  });

  ipcMain.handle("providers:openConfig", async (_e, providerId: ProviderId) => {
    const def = getDef(providerId);
    const target = def.configPaths.map((p) => expandHome(p)).find((p) => existsSync(p));
    if (target) {
      await shell.openPath(target);
      return true;
    }
    return false;
  });

  ipcMain.handle("providers:openDocs", async (_e, providerId: ProviderId) => {
    const url = getDef(providerId).docsUrl;
    if (url) await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("statuses:refresh", async () => {
    invalidateHistory();
    return providerStatuses();
  });

  ipcMain.handle("history:list", async (_e, args: { providerId: ProviderId; fresh?: boolean }) => {
    const store = loadStore();
    const convs = await listConversations(args.providerId, store.projects, Boolean(args.fresh));
    return mergeLocal(args.providerId, convs);
  });

  ipcMain.handle("history:all", async (_e, fresh = false) => {
    const store = loadStore();
    const all: any[] = [];
    for (const def of getAllProviderDefs()) {
      if (def.id === "cursor" || def.custom) {
        all.push(...mergeLocal(def.id, []));
        continue;
      }
      try {
        const convs = await listConversations(def.id, store.projects, fresh);
        all.push(...mergeLocal(def.id, convs));
      } catch {
        all.push(...mergeLocal(def.id, []));
      }
    }
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    return all;
  });

  ipcMain.handle(
    "history:messages",
    async (_e, args: { providerId: ProviderId; nativeId: string; conversationId?: string; fresh?: boolean }) => {
      if (args.conversationId?.startsWith("local:")) {
        const local = loadStore().localConversations.find((c) => c.id === args.conversationId);
        return local?.messages ?? [];
      }
      return getMessages(args.providerId, args.nativeId, Boolean(args.fresh));
    },
  );

  ipcMain.handle("history:search", async (_e, args: { query: string; providers?: ProviderId[] }) => {
    const store = loadStore();
    const q = (args.query || "").trim();
    const all = await (async () => {
      const arr: any[] = [];
      for (const def of getAllProviderDefs()) {
        if (args.providers?.length && !args.providers.includes(def.id)) continue;
        try {
          arr.push(...mergeLocal(def.id, await listConversations(def.id, store.projects)));
        } catch {
          /* ignore */
        }
      }
      return arr;
    })();
    const ql = q.toLowerCase();
    const conversations = q ? all.filter((c) => c.title.toLowerCase().includes(ql) || (c.preview || "").toLowerCase().includes(ql) || (c.projectPath || "").toLowerCase().includes(ql)) : all;
    const projects = store.projects.filter((p) => !q || p.name.toLowerCase().includes(ql) || p.directory.toLowerCase().includes(ql));
    const messages: { conversation: any; message: any }[] = [];
    if (q) {
      // Local conversations: scan in-memory messages directly
      for (const local of store.localConversations) {
        if (args.providers?.length && !args.providers.includes(local.providerId)) continue;
        const conv = all.find((c) => c.id === local.id);
        if (!conv) continue;
        for (const m of local.messages) {
          if (messages.length >= 60) break;
          if (m.content.toLowerCase().includes(ql)) messages.push({ conversation: conv, message: m });
        }
      }
      for (const def of getAllProviderDefs()) {
        if (messages.length >= 60) break;
        if (getDef(def.id).custom || def.id === "cursor") continue;
        if (args.providers?.length && !args.providers.includes(def.id)) continue;
        const hits = await searchInProvider(def.id, q, store.projects);
        for (const h of hits) {
          if (messages.length >= 60) break;
          const conv = all.find((c) => c.id === h.conversation.id);
          if (conv) messages.push({ conversation: { ...conv, favorite: Boolean(store.preferences.favorites[conv.id]), archived: Boolean(store.preferences.archived[conv.id]) }, message: h.message });
        }
      }
    }
    return { conversations, projects, messages };
  });

  ipcMain.handle("history:invalidate", (_e, providerId?: ProviderId) => {
    invalidateHistory(providerId);
    return true;
  });

  ipcMain.handle("local:save", (_e, conv: LocalConversation) => {
    saveLocalConversation(conv);
    return true;
  });

  ipcMain.handle("local:delete", (_e, id: string) => {
    deleteLocalConversation(id);
    return true;
  });

  ipcMain.handle("prefs:get", () => loadStore().preferences);
  ipcMain.handle("prefs:set", (_e, patch: any) => {
    const prefs = setPreferences(patch);
    syncDefs();
    return prefs;
  });

  ipcMain.handle("projects:diff", (_e, directory: string) => getProjectDiff(directory));
  ipcMain.handle("projects:gitState", (_e, directory: string) => getGitState(directory));
  ipcMain.handle("projects:gitStage", (_e, directory: string, paths: string[] = []) => gitStage(directory, paths));
  ipcMain.handle("projects:gitUnstage", (_e, directory: string, paths: string[] = []) => gitUnstage(directory, paths));
  ipcMain.handle("projects:gitDiscard", (_e, directory: string, files: { path: string; untracked?: boolean }[]) => gitDiscard(directory, files));
  ipcMain.handle("projects:gitCommit", (_e, directory: string, message: string) => gitCommit(directory, message));
  ipcMain.handle("projects:scripts", (_e, directory: string) => getPackageScripts(directory));
  ipcMain.handle("files:tree", (_e, directory: string) => listProjectTree(directory));
  ipcMain.handle("files:search", (_e, directory: string, query: string) => searchProject(directory, query));
  ipcMain.handle("app:shellInfo", () => {
    const shell = process.env.SHELL || "/bin/zsh";
    const name = path.basename(shell);
    let version = "";
    try {
      const res = spawnSync(shell, ["--version"], { encoding: "utf8", timeout: 3000 });
      version = ((res.stdout || res.stderr || "").split("\n")[0] || "").trim();
    } catch {
      version = "";
    }
    return { shell, shellName: name, shellVersion: version, node: process.version, platform: process.platform };
  });
  ipcMain.handle("files:read", (_e, args: { projectDir: string; path: string }) => {
    const store = loadStore();
    if (!store.projects.some((p) => p.directory === expandHome(args.projectDir))) return { content: "", exists: false, error: "Project is not registered" };
    return readProjectFile(args.projectDir, args.path);
  });
  ipcMain.handle("files:write", (_e, args: { projectDir: string; path: string; content: string }) => {
    const store = loadStore();
    if (!store.projects.some((p) => p.directory === expandHome(args.projectDir))) return { ok: false, error: "Project is not registered" };
    const res = writeProjectFile(args.projectDir, args.path, args.content);
    if (res.ok) appendLog("opencode", `file saved: ${args.path}`);
    return res;
  });
  ipcMain.handle("files:exists", (_e, args: { projectDir: string; path: string }) => projectFileExists(args.projectDir, args.path));

  ipcMain.handle("projects:list", () => {
    const store = loadStore();
    return store.projects.map((p) => {
      const vcs = existsSync(p.directory) ? gitInfo(p.directory) : p.vcs;
      return { ...p, vcs, exists: existsSync(p.directory) };
    });
  });

  ipcMain.handle("projects:upsert", (_e, input: Partial<Project> & { name: string; directory: string }) => {
    const directory = expandHome(input.directory.trim());
    const vcs = gitInfo(directory);
    const project = upsertProject({ ...input, directory, vcs, preferredProvider: input.preferredProvider || "opencode" });
    return { ...project, exists: existsSync(directory) };
  });

  ipcMain.handle("projects:delete", (_e, id: string) => {
    deleteProject(id);
    return true;
  });

  ipcMain.handle("projects:git", (_e, directory: string) => ({
    vcs: gitInfo(expandHome(directory)),
    changes: gitFileDiffSummary(expandHome(directory)),
  }));

  ipcMain.handle("run:start", (_e, args: { providerId: ProviderId; prompt: string; options: RunOptions; executable?: string }) => {
    syncDefs();
    return startRun(
      { providerId: args.providerId, prompt: args.prompt, options: args.options, executable: args.executable },
      emitRunEvent,
    );
  });

  ipcMain.handle("run:cancel", (_e, runId: string) => cancelRun(runId));
  ipcMain.handle("run:list", () => listActiveRuns());

  ipcMain.handle("terminal:create", (_e, args: any) => {
    if (!mainWindow) return null;
    return createTerminal({ ...args, win: mainWindow });
  });
  ipcMain.handle("terminal:write", (_e, id: string, data: string) => writeTerminal(id, data));
  ipcMain.handle("terminal:resize", (_e, id: string, cols: number, rows: number) => resizeTerminal(id, cols, rows));
  ipcMain.handle("terminal:kill", (_e, id: string) => killTerminal(id));
  ipcMain.handle("terminal:list", () => listTerminals());

  ipcMain.handle("dialog:pickDirectory", async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory", "createDirectory"] });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle("dialog:pickFiles", async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, { properties: ["openFile", "multiSelections"] });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle("shell:openPath", async (_e, p: string) => {
    return shell.openPath(expandHome(p));
  });

  ipcMain.handle("shell:showInFolder", (_e, p: string) => {
    shell.showItemInFolder(expandHome(p));
    return true;
  });

  ipcMain.handle("shell:openExternal", async (_e, url: string) => {
    if (/^https?:/.test(url)) await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("clipboard:write", (_e, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle("app:exportData", async (_e, data: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(homedir(), "Desktop", `multiagent-export-${Date.now()}.json`),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) return null;
    writeFileSync(res.filePath, data, "utf8");
    return res.filePath;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setName("MultiAgent");
    if (process.platform === "darwin") {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "MultiAgent",
            submenu: [
              { role: "about", label: "About MultiAgent" },
              { type: "separator" },
              { role: "hide", label: "Hide MultiAgent" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit", label: "Quit MultiAgent" },
            ],
          },
          { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
          { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
          { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "front" }] },
        ]),
      );
    }
    registerIpc();
    syncDefs();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    killAllTerminals();
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    killAllTerminals();
  });
}

// keep imports used
void logFor;
void appendLog;
void mkdirSync;
void mutateStore;
