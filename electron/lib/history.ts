import { promises as fs } from "node:fs";
import path from "node:path";
import { Conversation, Message, ProviderId, TokenUsage, ToolCall } from "../../src/shared/types";
import { HOME, exists, expandHome, querySqlite, readJson, readText } from "./util";

const listCache = new Map<ProviderId, { at: number; data: Conversation[] }>();
const messageCache = new Map<string, { at: number; data: Message[] }>();
const CACHE_TTL = 30_000;

function safeJson<T = any>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function shortTitle(text: string, fallback = "Untitled conversation"): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 88 ? clean.slice(0, 85) + "…" : clean;
}

function fileUrlToPath(uri: string): string | null {
  if (!uri) return null;
  try {
    if (uri.startsWith("file://")) return decodeURIComponent(new URL(uri).pathname);
    return uri;
  } catch {
    return null;
  }
}

/** Strip internal/system scaffolding that CLIs inject into user turns. */
function cleanUserText(text: string): string {
  if (!text) return "";
  let t = text;
  const tags = ["environment_context", "permissions instructions", "user_instructions", "USER_REQUEST"];
  const matches = [...t.matchAll(/<([A-Z_]+)>([\s\S]*?)<\/\1>/g)];
  for (const m of matches) {
    if (m[1] === "USER_REQUEST") return m[2].trim();
  }
  t = t.replace(/<environment_context>[\s\S]*?<\/environment_context>/g, "");
  t = t.replace(/<permissions instructions>[\s\S]*?<\/permissions instructions>/g, "");
  t = t.replace(/<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/g, "");
  return t.trim() || text;
}

function shouldSkipUserText(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^<(environment_context|permissions instructions|user_instructions|system-reminder)/i.test(t)) return true;
  if (tags.some((tag) => t === `<${tag}>`)) return true;
  return false;
}

const tags = ["system-reminder", "context", "turn_aborted", "ide_opened_file"];

/* ------------------------------- OpenCode ------------------------------- */

function listOpencode(): Conversation[] {
  const db = expandHome("~/.local/share/opencode/opencode.db");
  if (!exists(db)) return [];
  // OpenCode groups sessions by its own project record (project.worktree). The session working
  // directory can be a task worktree/subfolder while the project root is the real project —
  // join the project table so chats group exactly as OpenCode's own interface does.
  const sessions = querySqlite<any>(
    db,
    `select s.id, s.title, s.directory, p.worktree as project_worktree, p.name as project_name,
            s.time_created, s.time_updated, s.model, s.agent,
            s.tokens_input, s.tokens_output, s.tokens_reasoning, s.tokens_cache_read, s.tokens_cache_write,
            s.parent_id, s.time_archived,
            (select count(*) from session_message m where m.session_id = s.id and m.type in ('user','assistant')) as message_count,
            (select json_extract(m.data, '$.text') from session_message m where m.session_id = s.id and m.type = 'user' order by m.seq limit 1) as first_user,
            (select json_extract(m.data, '$.text') from session_message m where m.session_id = s.id and m.type = 'user' order by m.seq desc limit 1) as last_user
       from session_v2 s
       left join project p on p.id = s.project_id
      order by s.time_updated desc
      limit 1500`,
  );
  return sessions
    .filter((s) => !s.parent_id)
    .map((s) => {
      const model = (() => {
        const m = safeJson<any>(s.model, s.model);
        if (m && typeof m === "object") return m.id || m.modelID || null;
        return typeof s.model === "string" ? s.model : null;
      })();
      const messages = Number(s.message_count) || 0;
      return {
        id: `opencode:${s.id}`,
        providerId: "opencode" as ProviderId,
        nativeId: s.id,
        title: s.title || shortTitle(cleanUserText(String(s.first_user || "")), path.basename(s.directory || "") || "Untitled"),
        projectPath: s.project_worktree || s.directory || null,
        directory: s.directory || null,
        createdAt: Number(s.time_created) || Date.now(),
        updatedAt: Number(s.time_updated) || Number(s.time_created) || Date.now(),
        model,
        tokens: {
          input: Number(s.tokens_input) || 0,
          output: Number(s.tokens_output) || 0,
          reasoning: Number(s.tokens_reasoning) || 0,
          cacheRead: Number(s.tokens_cache_read) || 0,
          cacheWrite: Number(s.tokens_cache_write) || 0,
        },
        messageCount: messages,
        preview: shortTitle(cleanUserText(String(s.last_user || s.first_user || "")), ""),
        favorite: false,
        archived: Boolean(s.time_archived),
        resumable: true,
        source: "imported" as const,
        raw: { agent: s.agent, directory: s.directory, worktree: s.project_worktree, projectName: s.project_name || undefined },
      };
    });
}

function readOpencodeMessages(nativeId: string): Message[] {
  const db = expandHome("~/.local/share/opencode/opencode.db");
  if (!exists(db)) return [];
  const safeId = nativeId.replace(/'/g, "''");
  const rows = querySqlite<any>(
    db,
    `select id, type, seq, time_created, data from session_message where session_id = '${safeId}' order by seq asc`,
  );
  // Newer OpenCode versions persist message parts in session_part instead of embedding them in message.data.content.
  const partRows = querySqlite<any>(
    db,
    `select message_id, ordinal, type, data from session_part where session_id = '${safeId}' order by message_id, ordinal asc`,
  );
  const partsByMessage = new Map<string, any[]>();
  for (const pr of partRows) {
    const arr = partsByMessage.get(pr.message_id) ?? [];
    arr.push({ type: pr.type, data: safeJson<any>(pr.data, {}) });
    partsByMessage.set(pr.message_id, arr);
  }
  const out: Message[] = [];
  for (const row of rows) {
    const data = safeJson<any>(row.data, {});
    const created = Number(data?.time?.created ?? data?.time_created ?? row.time_created) || Number(row.time_created) || Date.now();
    if (row.type === "user") {
      const text = cleanUserText(String(data.text ?? data.metadata?.displayText ?? ""));
      if (shouldSkipUserText(text)) continue;
      out.push({ id: `${nativeId}-${row.id}`, role: "user", content: text, createdAt: created, raw: data });
    } else if (row.type === "assistant") {
      const inlineContent: any[] = Array.isArray(data.content) ? data.content : [];
      const storedParts = partsByMessage.get(row.id) ?? [];
      const content: any[] =
        inlineContent.length > 0
          ? inlineContent
          : storedParts.map((p) => {
              if (p.type === "tool") return { type: "tool", ...p.data };
              if (p.type === "reasoning") return { type: "reasoning", text: p.data?.text ?? "" };
              return { type: "text", text: p.data?.text ?? p.data?.content ?? "" };
            });
      let text = "";
      let reasoning = "";
      const toolCalls: ToolCall[] = [];
      for (const part of content) {
        if (part.type === "text") text += part.text ?? "";
        else if (part.type === "reasoning") reasoning += part.text ?? "";
        else if (part.type === "tool") {
          toolCalls.push({
            id: part.callID || part.id || `${row.id}-${toolCalls.length}`,
            name: part.name || part.tool || "tool",
            status: part.state?.status === "completed" ? "completed" : part.state?.status === "error" ? "error" : "pending",
            input: part.state?.input ? JSON.stringify(part.state.input, null, 2) : part.input ? JSON.stringify(part.input, null, 2) : undefined,
            output: typeof part.state?.output === "string" ? part.state.output : part.state?.output ? JSON.stringify(part.state.output, null, 2) : undefined,
          });
        }
      }
      const tokens: TokenUsage | undefined = data.tokens
        ? {
            input: data.tokens.input,
            output: data.tokens.output,
            reasoning: data.tokens.reasoning,
            cacheRead: data.tokens.cache?.read,
            cacheWrite: data.tokens.cache?.write,
          }
        : undefined;
      if (!text.trim() && toolCalls.length === 0) continue;
      out.push({
        id: `${nativeId}-${row.id}`,
        role: "assistant",
        content: text,
        reasoning: reasoning || undefined,
        toolCalls: toolCalls.length ? toolCalls : undefined,
        createdAt: created,
        tokens,
        model: data.model?.id || data.model?.modelID,
        raw: data,
      });
    }
  }
  return out;
}

/* --------------------------------- Codex --------------------------------- */

async function walkFiles(root: string, match: (name: string) => boolean, max = 800): Promise<string[]> {
  const results: string[] = [];
  async function walk(dir: string, depth: number) {
    if (results.length >= max || depth > 6) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= max) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile() && match(entry.name)) results.push(full);
    }
  }
  await walk(root, 0);
  return results;
}

async function readMaybeZst(file: string): Promise<string> {
  if (file.endsWith(".zst")) {
    const buf = await fs.readFile(file);
    const { decompress } = await import("fzstd");
    return Buffer.from(decompress(new Uint8Array(buf))).toString("utf8");
  }
  return fs.readFile(file, "utf8");
}

function parseCodexRollout(text: string): { meta: any; messages: Message[]; model: string | null } {
  const meta: any = {};
  const eventMessages: Message[] = [];
  const responseMessages: Message[] = [];
  const tools = new Map<string, ToolCall>();
  const toolOrder: string[] = [];
  let model: string | null = null;
  let counter = 0;

  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const t = obj.type;
    const p = obj.payload ?? {};
    const ts = Date.parse(obj.timestamp || p.timestamp || "") || Date.now();
    if (t === "session_meta") Object.assign(meta, p);
    else if (t === "turn_context") {
      if (p.model) model = p.model;
      if (p.cwd && !meta.cwd) meta.cwd = p.cwd;
    } else if (t === "event_msg") {
      if (p.type === "user_message" && p.message) {
        const cleaned = cleanUserText(String(p.message));
        if (!shouldSkipUserText(cleaned)) eventMessages.push({ id: `u-${counter++}`, role: "user", content: cleaned, createdAt: ts });
      } else if (p.type === "agent_message" && p.message) {
        eventMessages.push({ id: `a-${counter++}`, role: "assistant", content: String(p.message), createdAt: ts, model: model ?? undefined });
      } else if (p.type === "token_count" && p.info?.total_token_usage) {
        // captured at conversation level later
      }
    } else if (t === "response_item") {
      if (p.type === "message") {
        const textParts = (Array.isArray(p.content) ? p.content : [])
          .map((c: any) => c?.text ?? "")
          .join("");
        if (p.role === "user") {
          const cleaned = cleanUserText(textParts);
          if (!shouldSkipUserText(cleaned)) responseMessages.push({ id: `u-${counter++}`, role: "user", content: cleaned, createdAt: ts });
        } else if (p.role === "assistant" && textParts.trim()) {
          responseMessages.push({ id: `a-${counter++}`, role: "assistant", content: textParts, createdAt: ts, model: model ?? undefined });
        }
      } else if (p.type === "function_call" || p.type === "custom_tool_call") {
        const id = p.call_id || p.id || `${counter++}`;
        tools.set(id, {
          id,
          name: p.name || "tool",
          status: "pending",
          input: typeof p.arguments === "string" ? p.arguments : p.input ? JSON.stringify(p.input, null, 2) : undefined,
        });
        toolOrder.push(id);
      } else if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
        const id = p.call_id || p.id;
        const tool = tools.get(id);
        if (tool) {
          tool.output = typeof p.output === "string" ? p.output : JSON.stringify(p.output, null, 2);
          tool.status = "completed";
        }
      }
    }
  }

  const messages = (eventMessages.length ? eventMessages : responseMessages).map((m) => ({ ...m }));
  // Attach tool calls to the assistant message that follows them (or last assistant message).
  for (const id of toolOrder) {
    const tool = tools.get(id);
    if (!tool) continue;
    const label = tool.name;
    let target = [...messages].reverse().find((m) => m.role === "assistant");
    if (!target) {
      target = { id: `tool-${id}`, role: "assistant", content: "", createdAt: Date.now(), toolCalls: [] };
      messages.push(target);
    }
    target.toolCalls = target.toolCalls ?? [];
    target.toolCalls.push({ ...tool, name: label });
  }
  return { meta, messages, model };
}

function codexIdFromFile(file: string): string {
  const base = path.basename(file).replace(/\.jsonl(\.zst)?$/, "");
  const m = base.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return m ? m[1] : base;
}

async function listCodex(): Promise<Conversation[]> {
  const root = expandHome("~/.codex/sessions");
  if (!exists(root)) return [];
  const files = await walkFiles(root, (n) => n.startsWith("rollout-") && (n.endsWith(".jsonl") || n.endsWith(".jsonl.zst")));
  const withStat = await Promise.all(
    files.map(async (f) => ({ f, mtime: (await fs.stat(f)).mtimeMs })),
  );
  withStat.sort((a, b) => b.mtime - a.mtime);
  const out: Conversation[] = [];
  for (const { f } of withStat.slice(0, 350)) {
    let text = "";
    try {
      text = await readMaybeZst(f);
    } catch {
      continue;
    }
    const { meta, messages } = parseCodexRollout(text);
    const firstUser = messages.find((m) => m.role === "user");
    const firstAssistant = messages.find((m) => m.role === "assistant" && m.content.trim());
    const nativeId = meta.id || meta.session_id || codexIdFromFile(f);
    const created = Date.parse(meta.timestamp || "") || (await fs.stat(f)).birthtimeMs || Date.now();
    const lastTs = messages.length ? messages[messages.length - 1].createdAt : created;
    const usageMatch = [...text.matchAll(/"total_token_usage":\{([^}]*)\}/g)].pop();
    let tokens: TokenUsage = {};
    if (usageMatch) {
      const input = usageMatch[1].match(/"input_tokens":(\d+)/);
      const cached = usageMatch[1].match(/"cached_input_tokens":(\d+)/);
      const output = usageMatch[1].match(/"output_tokens":(\d+)/);
      const reasoning = usageMatch[1].match(/"reasoning_output_tokens":(\d+)/);
      tokens = {
        input: input ? Number(input[1]) : undefined,
        cacheRead: cached ? Number(cached[1]) : undefined,
        output: output ? Number(output[1]) : undefined,
        reasoning: reasoning ? Number(reasoning[1]) : undefined,
      };
    }
    out.push({
      id: `codex:${nativeId}`,
      providerId: "codex",
      nativeId,
      title: shortTitle(firstUser?.content || "", path.basename(meta.cwd || "") || "Codex session"),
      projectPath: meta.cwd || null,
      directory: meta.cwd || null,
      createdAt: created,
      updatedAt: Math.max(created, lastTs),
      model: meta.model || meta.model_provider || null,
      tokens,
      messageCount: messages.length,
      preview: shortTitle(firstAssistant?.content || firstUser?.content || "", ""),
      favorite: false,
      archived: false,
      resumable: true,
      source: "imported",
      raw: { file: path.basename(f), cliVersion: meta.cli_version, originator: meta.originator },
    });
  }
  return out;
}

async function readCodexMessages(nativeId: string): Promise<Message[]> {
  const root = expandHome("~/.codex/sessions");
  if (!exists(root)) return [];
  const files = await walkFiles(root, (n) => n.startsWith("rollout-") && (n.endsWith(".jsonl") || n.endsWith(".jsonl.zst")));
  const match = files.find((f) => codexIdFromFile(f) === nativeId);
  if (!match) return [];
  try {
    const { messages } = parseCodexRollout(await readMaybeZst(match));
    return messages.map((m, i) => ({ ...m, id: `${nativeId}-${i}` }));
  } catch {
    return [];
  }
}

/* ------------------------------ Claude Code ------------------------------ */

async function listClaude(): Promise<Conversation[]> {
  const root = expandHome("~/.claude/projects");
  if (!exists(root)) return [];
  let dirs: string[] = [];
  try {
    dirs = (await fs.readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name));
  } catch {
    return [];
  }
  const files: { f: string; mtime: number }[] = [];
  for (const dir of dirs) {
    const entries = await walkFiles(dir, (n) => n.endsWith(".jsonl"), 200);
    for (const f of entries) {
      const st = await fs.stat(f).catch(() => null);
      if (st) files.push({ f, mtime: st.mtimeMs });
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  const out: Conversation[] = [];
  for (const { f } of files.slice(0, 300)) {
    let text = "";
    try {
      text = await fs.readFile(f, "utf8");
    } catch {
      continue;
    }
    let sessionId = path.basename(f, ".jsonl");
    let cwd: string | null = null;
    let created: number | null = null;
    let updated: number | null = null;
    let firstUser = "";
    let lastAssistant = "";
    let count = 0;
    let model: string | null = null;
    const tokens: TokenUsage = {};
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let obj: any;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }
      if (obj.sessionId) sessionId = obj.sessionId;
      if (obj.cwd) cwd = obj.cwd;
      const ts = Date.parse(obj.timestamp || "") || null;
      if (ts) {
        created = created === null ? ts : Math.min(created, ts);
        updated = updated === null ? ts : Math.max(updated, ts);
      }
      if (obj.type === "summary" && obj.summary && !firstUser) firstUser = String(obj.summary);
      const content = obj.message?.content;
      const blocks: any[] = Array.isArray(content) ? content : typeof content === "string" ? [{ type: "text", text: content }] : [];
      const textBlocks = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      if (obj.type === "user" && !obj.isMeta) {
        const cleaned = cleanUserText(textBlocks);
        if (cleaned && !shouldSkipUserText(cleaned) && !blocks.some((b) => b.type === "tool_result")) {
          if (!firstUser) firstUser = cleaned;
          count++;
        }
      } else if (obj.type === "assistant") {
        if (obj.message?.model) model = obj.message.model;
        if (textBlocks.trim()) {
          lastAssistant = textBlocks;
          count++;
        }
        const usage = obj.message?.usage;
        if (usage) {
          tokens.input = (tokens.input ?? 0) + (usage.input_tokens ?? 0);
          tokens.output = (tokens.output ?? 0) + (usage.output_tokens ?? 0);
          tokens.cacheRead = (tokens.cacheRead ?? 0) + (usage.cache_read_input_tokens ?? 0);
          tokens.cacheWrite = (tokens.cacheWrite ?? 0) + (usage.cache_creation_input_tokens ?? 0);
        }
      }
    }
    out.push({
      id: `claude:${sessionId}`,
      providerId: "claude",
      nativeId: sessionId,
      title: shortTitle(firstUser, path.basename(cwd || "") || "Claude session"),
      projectPath: cwd,
      directory: cwd,
      createdAt: created ?? Date.now(),
      updatedAt: updated ?? created ?? Date.now(),
      model,
      tokens,
      messageCount: count,
      preview: shortTitle(lastAssistant, ""),
      favorite: false,
      archived: false,
      resumable: true,
      source: "imported",
      raw: { file: path.relative(root, f) },
    });
  }
  return out;
}

async function readClaudeMessages(nativeId: string): Promise<Message[]> {
  const root = expandHome("~/.claude/projects");
  if (!exists(root)) return [];
  const files = await walkFiles(root, (n) => n.endsWith(`${nativeId}.jsonl`), 5);
  if (!files.length) return [];
  let text = "";
  try {
    text = await fs.readFile(files[0], "utf8");
  } catch {
    return [];
  }
  const messages: Message[] = [];
  const toolCalls = new Map<string, ToolCall>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (obj.type !== "user" && obj.type !== "assistant") continue;
    const content = obj.message?.content;
    const blocks: any[] = Array.isArray(content) ? content : typeof content === "string" ? [{ type: "text", text: content }] : [];
    const ts = Date.parse(obj.timestamp || "") || Date.now();
    const textParts = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const thinking = blocks.filter((b) => b.type === "thinking").map((b) => b.thinking).join("\n");
    if (obj.type === "user") {
      for (const b of blocks) {
        if (b.type === "tool_result") {
          const tc = toolCalls.get(b.tool_use_id);
          if (tc) {
            tc.output = typeof b.content === "string" ? b.content : JSON.stringify(b.content, null, 2);
            tc.status = b.is_error ? "error" : "completed";
          }
        }
      }
      const cleaned = cleanUserText(textParts);
      if (cleaned && !shouldSkipUserText(cleaned) && !blocks.every((b) => b.type === "tool_result")) {
        messages.push({ id: `${nativeId}-${obj.uuid || messages.length}`, role: "user", content: cleaned, createdAt: ts, raw: obj });
      }
    } else {
      const calls: ToolCall[] = [];
      for (const b of blocks) {
        if (b.type === "tool_use") {
          const tc: ToolCall = {
            id: b.id,
            name: b.name || "tool",
            status: "pending",
            input: JSON.stringify(b.input ?? {}, null, 2),
          };
          toolCalls.set(tc.id, tc);
          calls.push(tc);
        }
      }
      if (!textParts.trim() && !calls.length) continue;
      messages.push({
        id: `${nativeId}-${obj.uuid || messages.length}`,
        role: "assistant",
        content: textParts,
        reasoning: thinking || undefined,
        toolCalls: calls.length ? calls : undefined,
        createdAt: ts,
        model: obj.message?.model,
        tokens: obj.message?.usage
          ? {
              input: obj.message.usage.input_tokens,
              output: obj.message.usage.output_tokens,
              cacheRead: obj.message.usage.cache_read_input_tokens,
              cacheWrite: obj.message.usage.cache_creation_input_tokens,
            }
          : undefined,
        raw: obj,
      });
    }
  }
  return messages;
}

/* --------------------------------- Gemini -------------------------------- */

async function listGemini(): Promise<Conversation[]> {
  const root = expandHome("~/.gemini/tmp");
  if (!exists(root)) return [];
  const projects = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const out: Conversation[] = [];
  for (const proj of projects) {
    if (!proj.isDirectory()) continue;
    const projDir = path.join(root, proj.name);
    const chatFiles = await walkFiles(path.join(projDir, "chats"), (n) => n.endsWith(".json"), 100);
    let projectRoot: string | null = null;
    try {
      projectRoot = (await fs.readFile(path.join(projDir, ".project_root"), "utf8")).trim();
    } catch {
      /* ignore */
    }
    for (const f of chatFiles) {
      const data = readJson<any>(f);
      if (!data) continue;
      const msgs: any[] = Array.isArray(data.messages) ? data.messages : [];
      const firstUser = msgs.find((m) => m.type === "user");
      const lastGemini = [...msgs].reverse().find((m) => m.type === "gemini" && typeof m.content === "string");
      const nativeId = data.sessionId || path.basename(f, ".json");
      const contentText = (m: any) => (typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((c: any) => c.text ?? "").join("\n") : "");
      out.push({
        id: `gemini:${nativeId}`,
        providerId: "gemini",
        nativeId,
        title: shortTitle(cleanUserText(contentText(firstUser ?? {})), path.basename(projectRoot || "") || "Gemini session"),
        projectPath: projectRoot,
        directory: projectRoot,
        createdAt: Date.parse(data.startTime || "") || Date.now(),
        updatedAt: Date.parse(data.lastUpdated || data.startTime || "") || Date.now(),
        model: data.model || msgs.find((m) => m.model)?.model || null,
        tokens: {},
        messageCount: msgs.length,
        preview: shortTitle(contentText(lastGemini ?? {}), ""),
        favorite: false,
        archived: false,
        resumable: true,
        source: "imported",
        raw: { file: path.relative(root, f) },
      });
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function readGeminiMessages(nativeId: string): Promise<Message[]> {
  const root = expandHome("~/.gemini/tmp");
  if (!exists(root)) return [];
  const files = await walkFiles(root, (n) => n === `${nativeId}.json` || n === `session-${nativeId}.json` || n.endsWith(`${nativeId}.json`), 5);
  if (!files.length) return [];
  const data = readJson<any>(files[0]);
  if (!data) return [];
  const msgs: any[] = Array.isArray(data.messages) ? data.messages : [];
  const contentText = (m: any) => (typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((c: any) => c.text ?? "").join("\n") : "");
  const out: Message[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const text = contentText(m);
    const createdAt = Date.parse(m.timestamp || "") || Date.parse(data.startTime || "") || Date.now();
    if (m.type === "user") {
      const cleaned = cleanUserText(text);
      if (shouldSkipUserText(cleaned)) continue;
      out.push({ id: `${nativeId}-${i}`, role: "user", content: cleaned, createdAt, raw: m });
    } else if (m.type === "gemini" || m.type === "model") {
      const toolCalls: ToolCall[] = (m.toolCalls ?? []).map((tc: any, j: number) => ({
        id: tc.id || `${nativeId}-${i}-tool-${j}`,
        name: tc.name || "tool",
        status: "completed",
        input: JSON.stringify(tc.args ?? tc.input ?? {}, null, 2),
        output: tc.result !== undefined ? (typeof tc.result === "string" ? tc.result : JSON.stringify(tc.result, null, 2)) : undefined,
      }));
      if (!text.trim() && !toolCalls.length) continue;
      const tokens = m.tokens
        ? { input: m.tokens.input ?? m.tokens.prompt, output: m.tokens.output ?? m.tokens.candidates, reasoning: m.tokens.thoughts }
        : undefined;
      out.push({
        id: `${nativeId}-${i}`,
        role: "assistant",
        content: text,
        toolCalls: toolCalls.length ? toolCalls : undefined,
        createdAt,
        tokens,
        model: m.model,
        raw: m,
      });
    }
  }
  return out;
}

/* ------------------------------- Antigravity ------------------------------ */

async function listAntigravity(): Promise<Conversation[]> {
  const db = expandHome("~/.gemini/antigravity-cli/conversation_summaries.db");
  if (!exists(db)) return [];
  const rows = querySqlite<any>(
    db,
    `select conversation_id, title, preview, step_count, last_modified_time, workspace_uris, status, source, project_id
       from conversation_summaries
      order by last_modified_time desc
      limit 800`,
  );
  return rows.map((r) => {
    const uris: string[] = safeJson<string[]>(r.workspace_uris, []);
    const dir = uris.map(fileUrlToPath).find(Boolean) ?? null;
    const created = Date.parse(r.last_modified_time || "") || Date.now();
    return {
      id: `antigravity:${r.conversation_id}`,
      providerId: "antigravity" as ProviderId,
      nativeId: r.conversation_id,
      title: shortTitle(r.title || "", path.basename(dir || "") || "Antigravity session"),
      projectPath: dir,
      directory: dir,
      createdAt: created,
      updatedAt: created,
      model: null,
      tokens: {},
      messageCount: Number(r.step_count) || 0,
      preview: shortTitle(String(r.preview || ""), ""),
      favorite: false,
      archived: false,
      resumable: true,
      source: "imported" as const,
      raw: { status: r.status, source: r.source, projectId: r.project_id },
    };
  });
}

async function readAntigravityMessages(nativeId: string): Promise<Message[]> {
  const safe = nativeId.replace(/[^a-zA-Z0-9-]/g, "");
  const base = expandHome(`~/.gemini/antigravity-cli/brain/${safe}/.system_generated/logs`);
  const candidates = [path.join(base, "transcript.jsonl"), path.join(base, "transcript_full.jsonl")];
  let text: string | null = null;
  for (const c of candidates) {
    text = readText(c);
    if (text && text.trim()) break;
    text = null;
  }
  if (!text) return [];
  const out: Message[] = [];
  const tools = new Map<string, ToolCall>();
  let idx = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let obj: any;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const createdAt = Date.parse(obj.created_at || "") || Date.now();
    const contentText = (c: any) => {
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.map((p: any) => (typeof p === "string" ? p : p?.text ?? p?.content ?? "")).join("\n");
      if (c && typeof c === "object") return c.text ?? c.content ?? JSON.stringify(c);
      return "";
    };
    const type = String(obj.type || "");
    if (type === "USER_INPUT" || type === "USER_EXPLICIT") {
      const cleaned = cleanUserText(contentText(obj.content));
      if (shouldSkipUserText(cleaned)) continue;
      out.push({ id: `${nativeId}-${idx++}`, role: "user", content: cleaned, createdAt, raw: obj });
    } else if (type === "PLANNER_RESPONSE" || type === "MODEL_RESPONSE") {
      const textContent = contentText(obj.content);
      const reasoningText = typeof obj.thinking === "string" ? obj.thinking : "";
      const calls: ToolCall[] = Array.isArray(obj.tool_calls)
        ? obj.tool_calls.map((tc: any, j: number) => ({
            id: tc.id || tc.call_id || `${nativeId}-${idx}-tool-${j}`,
            name: tc.name || "tool",
            status: "completed",
            input: JSON.stringify(tc.args ?? tc.arguments ?? tc.input ?? {}, null, 2),
            output: tc.result !== undefined ? String(tc.result) : undefined,
          }))
        : [];
      if (!textContent.trim() && !calls.length && !reasoningText.trim() && !obj.error) continue;
      out.push({
        id: `${nativeId}-${idx++}`,
        role: "assistant",
        content: textContent || (obj.error ? `⚠ ${String(obj.error)}` : ""),
        reasoning: reasoningText || undefined,
        toolCalls: calls.length ? calls : undefined,
        createdAt,
        model: obj.model,
        tokens: obj.input_tokens || obj.output_tokens ? { input: obj.input_tokens, output: obj.output_tokens, cacheRead: obj.cache_read_tokens } : undefined,
        raw: obj,
      });
    } else if (type.includes("TOOL")) {
      // tool result lines are skipped / attached through step payloads when present
      void tools;
    }
  }
  return out;
}

/* ---------------------------------- Aider --------------------------------- */

function parseAiderMarkdown(md: string, origin: string, projectPath: string | null): Conversation[] {
  const sections = md.split(/^# aider chat started at (.+)$/m).slice(1);
  const out: Conversation[] = [];
  for (let i = 0; i + 1 < sections.length; i += 2) {
    const startedRaw = sections[i].trim();
    const body = sections[i + 1] ?? "";
    const created = Date.parse(startedRaw.replace(/(\d)(am|pm)/i, "$1 $2")) || Date.parse(startedRaw) || Date.now();
    const parts = body.split(/^#### /m).slice(1);
    const messages: Message[] = [];
    let title = "";
    let ts = created;
    for (const part of parts) {
      const nl = part.indexOf("\n");
      const header = nl >= 0 ? part.slice(0, nl).trim() : part.trim();
      const content = nl >= 0 ? part.slice(nl + 1).trim() : "";
      const isUser = /^(user|you)>?/i.test(header) || /^user$/i.test(header);
      if (!content) continue;
      if (isUser) {
        if (!title) title = content;
        messages.push({ id: `aider-${origin}-${i}-${messages.length}`, role: "user", content, createdAt: ts });
        ts += 1000;
      } else {
        messages.push({ id: `aider-${origin}-${i}-${messages.length}`, role: "assistant", content, createdAt: ts });
        ts += 1000;
      }
    }
    if (!messages.length) continue;
    const firstUser = messages.find((m) => m.role === "user");
    out.push({
      id: `aider:${origin}-${i}`,
      providerId: "aider",
      nativeId: `${origin}-${i}`,
      title: shortTitle(title, "Aider chat"),
      projectPath,
      directory: projectPath,
      createdAt: created,
      updatedAt: Math.max(created, ts),
      model: null,
      tokens: {},
      messageCount: messages.length,
      preview: shortTitle(messages.filter((m) => m.role === "assistant").pop()?.content || firstUser?.content || "", ""),
      favorite: false,
      archived: false,
      resumable: false,
      source: "imported",
      raw: { historyFile: origin },
    });
  }
  return out;
}

async function listAider(projects: { directory: string }[]): Promise<Conversation[]> {
  const out: Conversation[] = [];
  const homeMd = readText("~/.aider.chat.history.md");
  if (homeMd) out.push(...parseAiderMarkdown(homeMd, "home", null));
  for (const p of projects) {
    const md = readText(path.join(p.directory, ".aider.chat.history.md"));
    if (md) out.push(...parseAiderMarkdown(md, p.directory, p.directory));
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/* --------------------------------- Facade --------------------------------- */

export async function listConversations(
  providerId: ProviderId,
  projects: { directory: string }[] = [],
  fresh = false,
): Promise<Conversation[]> {
  const cached = listCache.get(providerId);
  if (!fresh && cached && Date.now() - cached.at < CACHE_TTL) return cached.data;
  let data: Conversation[] = [];
  try {
    switch (providerId) {
      case "opencode":
        data = listOpencode();
        break;
      case "codex":
        data = await listCodex();
        break;
      case "claude":
        data = await listClaude();
        break;
      case "gemini":
        data = await listGemini();
        break;
      case "antigravity":
        data = await listAntigravity();
        break;
      case "aider":
        data = await listAider(projects);
        break;
      case "cursor":
      case "custom":
        data = [];
        break;
    }
  } catch (err) {
    console.error(`[history] failed to list ${providerId}:`, err);
    data = [];
  }
  listCache.set(providerId, { at: Date.now(), data });
  return data;
}

export async function getMessages(
  providerId: ProviderId,
  nativeId: string,
  fresh = false,
): Promise<Message[]> {
  const key = `${providerId}:${nativeId}`;
  const cached = messageCache.get(key);
  if (!fresh && cached && Date.now() - cached.at < CACHE_TTL) return cached.data;
  let data: Message[] = [];
  try {
    switch (providerId) {
      case "opencode":
        data = readOpencodeMessages(nativeId);
        break;
      case "codex":
        data = await readCodexMessages(nativeId);
        break;
      case "claude":
        data = await readClaudeMessages(nativeId);
        break;
      case "gemini":
        data = await readGeminiMessages(nativeId);
        break;
      case "antigravity":
        data = await readAntigravityMessages(nativeId);
        break;
      case "aider": {
        const idx = Number(nativeId.split("-").pop());
        const origin = nativeId.replace(/-\d+$/, "");
        const md = origin === "home" ? readText("~/.aider.chat.history.md") : readText(path.join(origin, ".aider.chat.history.md"));
        if (md) {
          const all = parseAiderMarkdown(md, origin, origin === "home" ? null : origin);
          const conv = all.find((c) => Number(c.nativeId.split("-").pop()) === idx);
          if (conv) {
            // re-parse messages directly by re-running parser on matching section
            const sections = md.split(/^# aider chat started at (.+)$/m).slice(1);
            const body = sections[idx * 2 + 1] ?? "";
            const parts = body.split(/^#### /m).slice(1);
            data = parts
              .map((part, j) => {
                const nl = part.indexOf("\n");
                const header = nl >= 0 ? part.slice(0, nl).trim() : "";
                const content = nl >= 0 ? part.slice(nl + 1).trim() : "";
                if (!content) return null;
                const isUser = /^(user|you)>?/i.test(header) || /^user$/i.test(header);
                return {
                  id: `${nativeId}-${j}`,
                  role: isUser ? ("user" as const) : ("assistant" as const),
                  content,
                  createdAt: conv.createdAt + j * 1000,
                };
              })
              .filter(Boolean) as Message[];
          }
        }
        break;
      }
      default:
        data = [];
    }
  } catch (err) {
    console.error(`[history] failed to read messages for ${key}:`, err);
    data = [];
  }
  messageCache.set(key, { at: Date.now(), data });
  return data;
}

export async function searchInProvider(
  providerId: ProviderId,
  query: string,
  projects: { directory: string }[] = [],
): Promise<{ conversation: Conversation; message: Message }[]> {
  if (providerId === "opencode" && query.trim()) {
    const db = expandHome("~/.local/share/opencode/opencode.db");
    if (!exists(db)) return [];
    const q = query.trim().replace(/'/g, "''");
    const rows = querySqlite<any>(
      db,
      `select session_id, id, type, time_created, data from session_message
        where (type = 'user' and json_extract(data, '$.text') like '%${q}%')
           or (type = 'assistant' and json_extract(data, '$.content') like '%${q}%')
        order by time_created desc limit 40`,
    );
    if (!rows.length) return [];
    const convs = await listConversations("opencode", projects);
    const byId = new Map(convs.map((c) => [c.nativeId, c]));
    const out: { conversation: Conversation; message: Message }[] = [];
    for (const r of rows) {
      const conv = byId.get(r.session_id);
      if (!conv) continue;
      const data = safeJson<any>(r.data, {});
      let text = "";
      if (r.type === "user") text = String(data.text ?? "");
      else text = (data.content ?? []).filter((p: any) => p.type === "text").map((p: any) => p.text).join("\n") || String(data.content ?? "");
      out.push({
        conversation: conv,
        message: { id: r.id, role: r.type, content: text, createdAt: Number(data?.time?.created) || Number(r.time_created) || Date.now() },
      });
    }
    return out;
  }
  const convs = (await listConversations(providerId, projects)).slice(0, 120);
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: { conversation: Conversation; message: Message }[] = [];
  for (const c of convs) {
    if (out.length >= 40) break;
    if (c.title.toLowerCase().includes(q)) {
      const msgs = await getMessages(providerId, c.nativeId);
      const firstUser = msgs.find((m) => m.role === "user");
      if (firstUser) out.push({ conversation: c, message: firstUser });
    }
    if (!c.preview && !c.title.toLowerCase().includes(q)) continue;
    const msgs = await getMessages(providerId, c.nativeId);
    for (const m of msgs) {
      if (out.length >= 40) break;
      if (m.content.toLowerCase().includes(q)) out.push({ conversation: c, message: m });
    }
  }
  return out;
}

export function invalidateHistory(providerId?: ProviderId) {
  if (providerId) {
    listCache.delete(providerId);
  } else {
    listCache.clear();
  }
  messageCache.clear();
}
