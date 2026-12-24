import { app, BrowserWindow, dialog, ipcMain, Menu, shell, clipboard } from "electron";
import path from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { ProviderId, RunEvent, RunOptions, LocalConversation, Project } from "../src/shared/types";
import { PROVIDER_DEFS, detectProvider, getDef, gitInfo, gitFileDiffSummary, logFor } from "./lib/providers";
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1540,
    height: 980,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: "#0a0c10",
    title: "MultiAgent",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 16, y: 16 },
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
  const prefs = custom ?? loadStore().preferences.customExecutables;
  const statuses = await Promise.all(PROVIDER_DEFS.map((def) => detectProvider(def, prefs[def.id])));
  // Attach history counts (uses cached list where possible)
  await Promise.all(
    statuses.map(async (s) => {
      if (s.id === "custom" || s.id === "cursor") {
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
    const def = getDef(id);
    if (customExecutable !== undefined) {
      setPreferences({ customExecutables: { ...loadStore().preferences.customExecutables, [id]: customExecutable } });
    }
    const status = await detectProvider(def, customExecutable ?? loadStore().preferences.customExecutables[id]);
    if (status.id !== "custom" && status.id !== "cursor") {
      try {
        status.historyCount = (await listConversations(status.id, loadStore().projects, true)).length;
      } catch {
        status.historyCount = 0;
      }
    }
    return status;
  });

  ipcMain.handle("providers:logs", (_e, providerId: ProviderId) => {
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
    for (const def of PROVIDER_DEFS) {
      if (def.id === "cursor" || def.id === "custom") {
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
      for (const def of PROVIDER_DEFS) {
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
      for (const def of PROVIDER_DEFS) {
        if (messages.length >= 60) break;
        if (def.id === "custom" || def.id === "cursor") continue;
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
  ipcMain.handle("prefs:set", (_e, patch: any) => setPreferences(patch));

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
