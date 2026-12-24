import { ChildProcess, spawn } from "node:child_process";
import { RunEvent, RunOptions, ProviderId, ToolCall } from "../../src/shared/types";
import { buildRunArgs, getDef, logFor, providerEnv } from "./providers";
import { augmentedPath, expandHome, findExecutable } from "./util";
import { appendLog } from "./store";

export interface StartRunPayload {
  providerId: ProviderId;
  prompt: string;
  options: RunOptions;
  executable?: string;
}

interface ActiveRun {
  id: string;
  providerId: ProviderId;
  child: ChildProcess;
  cancelled: boolean;
  startedAt: number;
}

type Emit = (event: RunEvent) => void;

const activeRuns = new Map<string, ActiveRun>();

export function listActiveRuns() {
  return [...activeRuns.values()].map((r) => ({
    runId: r.id,
    providerId: r.providerId,
    startedAt: r.startedAt,
  }));
}

export function cancelRun(runId: string): boolean {
  const run = activeRuns.get(runId);
  if (!run) return false;
  run.cancelled = true;
  try {
    if (run.child.pid) {
      try {
        process.kill(-run.child.pid, "SIGTERM");
      } catch {
        run.child.kill("SIGTERM");
      }
      setTimeout(() => {
        if (!run.child.killed) {
          try {
            if (run.child.pid) process.kill(-run.child.pid, "SIGKILL");
          } catch {
            run.child.kill("SIGKILL");
          }
        }
      }, 2500);
    }
  } catch {
    /* ignore */
  }
  return true;
}

export function startRun(payload: StartRunPayload, emit: Emit): { runId: string } | { error: string } {
  const def = getDef(payload.providerId);
  if (def.id === "custom") {
    // resolved below via custom executable passed in options.cwd companion? handled by caller through options.extraContext
  }
  let resolved: string | null = null;
  if (def.custom) {
    resolved = payload.executable
      ? findExecutable(payload.executable)
      : def.binaries[0]
        ? findExecutable(def.binaries[0])
        : null;
  } else {
    for (const bin of def.binaries) {
      resolved = findExecutable(bin);
      if (resolved) break;
    }
  }
  if (!resolved) {
    return { error: `${def.name} CLI was not found. Open the Providers dashboard to configure its executable path.` };
  }

  const { args, stdin } = buildRunArgs(def, payload.prompt, {
    model: payload.options.model,
    effort: payload.options.effort,
    mode: payload.options.mode,
    sandbox: payload.options.sandbox,
    approval: payload.options.approval,
    resumeSessionId: payload.options.resumeSessionId,
    files: payload.options.files?.map(expandHome),
  });

  const cwd = payload.options.cwd && expandHome(payload.options.cwd);
  const runId = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  let child: ChildProcess;
  try {
    child = spawn(resolved, args, {
      cwd: cwd || process.cwd(),
      env: { ...providerEnv(def), PATH: augmentedPath() },
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (err: any) {
    return { error: `Failed to start ${def.name}: ${err?.message ?? String(err)}` };
  }

  const run: ActiveRun = { id: runId, providerId: def.id, child, cancelled: false, startedAt: Date.now() };
  activeRuns.set(runId, run);

  const send = (event: Omit<RunEvent, "runId" | "providerId">) => emit({ ...event, runId, providerId: def.id });
  send({ type: "start", text: `${resolved} ${args.map((a, i) => (i === args.length - 1 && a.length > 200 ? "[prompt]" : a)).join(" ")}` });

  if (stdin !== undefined && child.stdin) {
    child.stdin.write(stdin);
    child.stdin.end();
  } else {
    child.stdin?.end();
  }

  let buffer = "";
  let stderrBuf = "";
  let accumulated = "";
  let reasoning = "";
  let sawStructured = false;
  let sawAnyText = false;
  let streamedText = false;
  let resultEmitted = false;
  let sessionId: string | undefined;
  const toolSnapshots = new Map<string, ToolCall>();

  const emitTextSnapshot = (text: string) => {
    if (!text) return;
    sawAnyText = true;
    if (text === accumulated) return;
    if (text.startsWith(accumulated)) {
      const delta = text.slice(accumulated.length);
      accumulated = text;
      if (delta) send({ type: "delta", text: delta });
    } else {
      // Provider emitted a delta (incremental) rather than a snapshot.
      accumulated += text;
      send({ type: "delta", text });
    }
  };

  const emitDelta = (text: string) => {
    if (!text) return;
    sawAnyText = true;
    streamedText = true;
    accumulated += text;
    send({ type: "delta", text });
  };

  const emitTool = (tool: ToolCall) => {
    sawStructured = true;
    // De-duplicate snapshots by id: only emit when state changed.
    const prev = toolSnapshots.get(tool.id);
    const merged = { ...prev, ...tool };
    const changed = !prev || prev.status !== merged.status || prev.output !== merged.output;
    if (!changed) return;
    toolSnapshots.set(tool.id, merged);
    send({ type: "tool", tool: merged });
  };

  const handleObject = (obj: any) => {
    sawStructured = true;
    if (!obj || typeof obj !== "object") return;
    const type = String(obj.type ?? obj.event ?? "");
    const candSession = obj.session_id ?? obj.sessionID ?? obj.sessionId ?? obj.conversation_id ?? obj.thread_id ?? obj.payload?.session_id ?? obj.part?.sessionID;
    if (candSession && !sessionId) {
      sessionId = String(candSession);
      send({ type: "session", sessionId });
    }

    // ---- Claude Code stream-json ----
    if (obj.type === "stream_event" && obj.event) {
      const ev = obj.event;
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") emitDelta(String(ev.delta.text ?? ""));
      else if (ev.type === "content_block_delta" && ev.delta?.type === "thinking_delta") {
        reasoning += String(ev.delta.thinking ?? "");
        send({ type: "reasoning", text: String(ev.delta.thinking ?? "") });
      }
      return;
    }
    if (obj.type === "assistant" && obj.message) {
      const content = obj.message.content;
      if (Array.isArray(content)) {
        for (const part of content) {
          if (part.type === "text" && !streamedText) emitTextSnapshot(String(part.text ?? ""));
          if (part.type === "tool_use") {
            emitTool({ id: part.id, name: part.name, status: "running", input: JSON.stringify(part.input ?? {}, null, 2) });
          }
        }
      }
      if (obj.message.usage) {
        send({
          type: "status",
          tokens: {
            input: obj.message.usage.input_tokens,
            output: obj.message.usage.output_tokens,
            cacheRead: obj.message.usage.cache_read_input_tokens,
            cacheWrite: obj.message.usage.cache_creation_input_tokens,
          },
        });
      }
      return;
    }
    if (obj.type === "user" && obj.message?.content) {
      const content = obj.message.content;
      if (Array.isArray(content)) {
        for (const part of content) {
          if (part.type === "tool_result") {
            const toolId = String(part.tool_use_id ?? "");
            const output = typeof part.content === "string" ? part.content : JSON.stringify(part.content, null, 2);
            emitTool({ id: toolId, name: toolSnapshots.get(toolId)?.name ?? "tool", status: part.is_error ? "error" : "completed", output });
          }
        }
      }
      return;
    }
    if (obj.type === "result") {
      const text = typeof obj.result === "string" ? obj.result : "";
      if (text && !streamedText) emitTextSnapshot(text);
      send({
        type: "result",
        text: accumulated || text || undefined,
        tokens: obj.usage
          ? {
              input: obj.usage.input_tokens,
              output: obj.usage.output_tokens,
              cacheRead: obj.usage.cache_read_input_tokens,
              cacheWrite: obj.usage.cache_creation_input_tokens,
            }
          : undefined,
        sessionId: obj.session_id || sessionId,
      });
      resultEmitted = true;
      return;
    }

    // ---- Codex exec --json ----
    if (obj.type === "item.completed" || obj.type === "item.started" || obj.type === "item.updated") {
      const item = obj.item ?? {};
      if (item.type === "agent_message" || item.type === "assistant_message") {
        if (typeof item.text === "string") emitTextSnapshot(item.text);
      } else if (item.type === "reasoning" && typeof item.text === "string") {
        reasoning = item.text;
        send({ type: "reasoning", text: item.text });
      } else if (item.type === "command_execution" || item.type === "file_change" || item.type === "mcp_tool_call" || item.type === "todo_list") {
        emitTool({
          id: String(item.id ?? `${item.type}-${toolSnapshots.size}`),
          name: item.type === "command_execution" ? "shell" : item.type === "file_change" ? "file_change" : item.type === "todo_list" ? "plan" : String(item.server ?? "tool"),
          status: obj.type === "item.completed" ? (item.status === "failed" ? "error" : "completed") : "running",
          input: item.command ? JSON.stringify({ command: item.command }, null, 2) : item.changes ? JSON.stringify(item.changes, null, 2) : item.arguments ? JSON.stringify(item.arguments, null, 2) : undefined,
          output: obj.type === "item.completed" ? (item.aggregated_output ?? item.result ?? item.output ?? undefined) : undefined,
        });
      }
      return;
    }
    if (obj.type === "turn.completed" && obj.usage) {
      send({ type: "status", tokens: { input: obj.usage.input_tokens, output: obj.usage.output_tokens, cacheRead: obj.usage.cached_input_tokens } });
      return;
    }
    if (obj.type === "thread.started" || obj.type === "thread.created" || obj.type === "session.created") {
      const id = obj.thread_id ?? obj.thread?.id ?? obj.session_id;
      if (id && !sessionId) {
        sessionId = String(id);
        send({ type: "session", sessionId });
      }
      return;
    }
    if (obj.type === "error" || obj.type === "turn.failed") {
      const message = obj.message ?? obj.error?.message ?? obj.error ?? "Provider reported an error";
      send({ type: "error", text: typeof message === "string" ? message : JSON.stringify(message) });
      return;
    }

    // ---- OpenCode run --format json ----
    if (type === "text" || type === "text-delta" || type === "text_delta") {
      if (typeof obj.text === "string") emitTextSnapshot(obj.text);
      else if (typeof obj.delta === "string") emitDelta(obj.delta);
      else if (typeof obj.part?.text === "string") emitTextSnapshot(obj.part.text);
      return;
    }
    if (type === "reasoning" || type === "thinking" || type === "reasoning-delta") {
      const t = obj.text ?? obj.delta ?? obj.part?.text ?? "";
      if (t) {
        reasoning += String(t);
        send({ type: "reasoning", text: String(t) });
      }
      return;
    }
    if (type === "tool_use" || type === "tool" || type === "tool-call" || type === "tool_start" || type === "tool_use_start") {
      const part = obj.part ?? obj;
      emitTool({
        id: String(part.callID ?? part.callId ?? part.id ?? `${part.name ?? "tool"}-${toolSnapshots.size}`),
        name: String(part.name ?? part.tool ?? "tool"),
        status: String(part.state?.status ?? obj.status ?? "running") === "completed" ? "completed" : "running",
        input: part.state?.input ? JSON.stringify(part.state.input, null, 2) : part.input ? JSON.stringify(part.input, null, 2) : undefined,
        output: typeof part.state?.output === "string" ? part.state.output : part.output ?? undefined,
      });
      return;
    }
    if (type === "tool_result" || type === "tool_result_end" || type === "tool-use-end") {
      const part = obj.part ?? obj;
      emitTool({
        id: String(part.callID ?? part.id ?? ""),
        name: String(part.name ?? part.tool ?? toolSnapshots.get(String(part.callID ?? part.id ?? ""))?.name ?? "tool"),
        status: part.state?.status === "error" || part.is_error ? "error" : "completed",
        output: typeof part.state?.output === "string" ? part.state.output : typeof part.output === "string" ? part.output : undefined,
      });
      return;
    }
    if (type === "step_finish" || type === "step-finish" || type === "message.completed" || type === "finish") {
      const tokens = obj.part?.tokens ?? obj.tokens;
      if (tokens) {
        send({
          type: "status",
          tokens: { input: tokens.input, output: tokens.output, reasoning: tokens.reasoning, cacheRead: tokens.cache?.read, cacheWrite: tokens.cache?.write },
        });
      }
      const cost = obj.part?.cost ?? obj.cost;
      if (typeof cost === "number" && cost > 0) send({ type: "status", text: `Cost: $${cost.toFixed(4)}` });
      return;
    }

    // ---- Misc / generic shapes ----
    if (typeof obj.result === "string" && (type === "final" || type === "complete" || type === "done" || type === "result")) {
      emitTextSnapshot(obj.result);
      resultEmitted = true;
      return;
    }
    if (type === "message" || type === "assistant_message" || type === "agent_message" || type === "response") {
      const text = obj.text ?? obj.message?.content ?? obj.content;
      if (typeof text === "string") emitTextSnapshot(text);
      else if (Array.isArray(text)) {
        for (const part of text) {
          if (part?.type === "text" && typeof part.text === "string") emitTextSnapshot(part.text);
          if (part?.type === "tool_use") emitTool({ id: part.id, name: part.name, status: "running", input: JSON.stringify(part.input ?? {}, null, 2) });
        }
      }
      return;
    }
    if (typeof obj.delta === "string") {
      emitDelta(obj.delta);
      return;
    }
    if (typeof obj.content === "string" && /delta|chunk/i.test(type)) {
      emitDelta(obj.content);
    }
  };

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) parsed.forEach(handleObject);
        else handleObject(parsed);
        return;
      } catch {
        /* not json — fall through */
      }
    }
    // plain-text output (aider, custom, cursor, non-json modes)
    if (!sawStructured) {
      emitDelta(line + "\n");
    }
  };

  child.stdout?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    buffer += text;
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, "");
      buffer = buffer.slice(idx + 1);
      processLine(line);
    }
  });

  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    stderrBuf += text;
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) {
        send({ type: "stderr", text: line });
        logFor(def.id, `stderr: ${line}`);
      }
    }
    const out = () => {
      const trimmed = chunk.toString("utf8").trim();
      if (trimmed) {
        appendLog(def.id, `run: ${trimmed.slice(0, 300)}`);
        try {
          // Lazy require to avoid using electron before ready in tests
          (globalThis as any).__multiagentEmitLog?.(def.id, trimmed);
        } catch {
          /* ignore */
        }
      }
    };
    out();
  });

  child.on("error", (err) => {
    activeRuns.delete(runId);
    send({ type: "error", text: `Process error: ${err.message}` });
    send({ type: "exit", code: -1 });
  });

  child.on("close", (code) => {
    if (buffer.trim()) processLine(buffer);
    activeRuns.delete(runId);
    if (!resultEmitted) {
      if (!sawAnyText && !accumulated) {
        const fallback = stderrBuf.trim().split(/\r?\n/).slice(-6).join("\n");
        if (fallback && code !== 0) {
          send({ type: "error", text: fallback });
        } else if (!run.cancelled) {
          send({ type: "result", text: accumulated || (code === 0 ? "(no output)" : fallback || undefined), sessionId });
        }
      } else {
        send({ type: "result", text: accumulated, sessionId });
      }
    }
    if (run.cancelled) send({ type: "stderr", text: "Process cancelled by user." });
    send({ type: "exit", code: code ?? 0, sessionId });
  });

  return { runId };
}
