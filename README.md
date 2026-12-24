# MultiAgent — Unified AI Agent Workspace

A production-oriented desktop command center for **locally installed AI coding agent CLIs**. Instead of switching between terminal windows and separate apps, MultiAgent gives you one polished interface for OpenCode, Codex, Antigravity, Claude Code, Gemini CLI, Aider, Cursor CLI and any other compatible CLI — while preserving each tool's native authentication, configuration, capabilities and conversation history.

> MultiAgent does **not** reimplement models or agent runtimes. It drives the real CLI binaries installed on your machine and reads their native history stores (read-only).

![stack](https://img.shields.io/badge/Electron-45-47848F) ![stack](https://img.shields.io/badge/Next.js-16-black) ![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/TypeScript-5-3178c6)

## Feature Overview

### Provider tabs (left sidebar)
- Dedicated tab per provider with icon, install/health status, CLI version, recent conversation count, live running indicator, keyboard shortcut (`⌘1`–`⌘8`).
- Expandable/collapsible sidebar, quick project switcher, recent conversations.
- Add/remove/configure providers from the **Providers** dashboard.

### Unified workspace
- Chat interface with real-time streaming from the native CLI, tool-call cards, reasoning blocks, markdown/code rendering, token usage and model badges.
- Provider-specific controls are preserved, not hidden: model selection, reasoning effort, execution mode, sandbox, approval mode (mapped to each CLI's native flags).
- File attachments, project/workspace selection, conversation titles, stop/cancel running processes, execution status.
- **Session continuation**: send a message in an imported historical session and MultiAgent resumes it natively with the provider's own session ID (when supported).
- **Cross-agent handoff**: continue work with another agent; the project directory, recent transcript and your instructions are passed explicitly as a handoff prompt (agents do not share memory).
- **Compare agents**: send the same prompt to multiple installed agents in parallel and compare responses side-by-side.

### Unified conversation history
- Imports existing conversations from each provider's native storage:
  - OpenCode — `~/.local/share/opencode/opencode.db` (`session_v2`, `session_message`, `session_part`, read-only)
  - Codex — `~/.codex/sessions/**/rollout-*.jsonl(.zst)` (zstd decompressed read-only)
  - Antigravity — `~/.gemini/antigravity-cli/conversation_summaries.db` + per-conversation transcript logs
  - Claude Code — `~/.claude/projects/*/*.jsonl`
  - Gemini CLI — `~/.gemini/tmp/*/chats/*.json`
  - Aider — `~/.aider.chat.history.md` + project `.aider.chat.history.md`
  - Cursor CLI — explicitly unsupported (no public history interface; limitation is shown, never fabricated)
- Preserves original provider, native session ID, timestamps, titles, messages, tool calls, project association, model and token metadata.
- Search by title, message content and project; filter by provider/project/pinned/archived; sort by newest/oldest/recently updated; group by date.
- Pin, archive locally, delete local conversations, open in original provider.
- Imported conversations stay read-only in meaning: the raw provider store is never modified.

### Projects
- Add/edit/remove projects with directory picker, git branch/remote/status detection, preferred provider, project instructions.
- Open the same project with any agent; list all conversations associated with a project.
- Each CLI keeps its own auth/config/session state — nothing is shared or overwritten between providers.

### Terminal
- Real PTY terminal (xterm.js + `@lydell/node-pty`, with child-process fallback) with multiple tabs, resizing, copy/paste, scrollback, fit-to-container, kill support.
- General shell sessions (`⌘``) and agent CLI sessions (clearly labeled "agent" and distinguishable), both working-directory aware.

### Provider management dashboard
- Installation status, CLI version, resolved executable path, authentication status (presence-based, never reads secrets into logs), config location, history availability/count, capability matrix, last connection, health.
- Detect, verify, configure executable path, open config, view integration logs, launch native interactive CLI, open provider docs.

### Global search & command palette (`⌘K`)
- Search conversations and message content across all providers, projects, agents and actions.

### Context panel (right)
- Project info, working directory, git branch, modified files (live refreshed), referenced files, agent activity, execution logs, context/token usage, model and session information. Toggle with `⌘⇧B`.

### Keyboard shortcuts
| Shortcut | Action |
| --- | --- |
| `⌘K` | Global search / command palette |
| `⌘N` | New conversation |
| `⌘1`–`⌘8` | Switch provider tab |
| `⌘B` | Toggle sidebar |
| `⌘⇧B` | Toggle context panel |
| `⌘`` ` | Toggle terminal |
| `⌘⇧H` | Unified history |
| `⌘⇧P` | Projects |
| `⌘⇧A` | Providers dashboard |
| `Esc` | Close modal / cancel running agent |

## Architecture

```
electron/
  main.ts              Electron main process: window, IPC, app lifecycle
  preload.ts           contextBridge API (window.multiagent)
  lib/
    providers.ts       Provider registry, detection, version/auth probing, native CLI arg builders
    history.ts         Per-provider read-only history adapters + normalized Conversation/Message model
    runner.ts          CLI execution manager: spawn, NDJSON/stream parsing, tool events, cancel, logs
    terminal.ts        PTY terminal sessions (node-pty + fallback)
    store.ts           JSON workspace store (projects, preferences, local conversations, logs)
    util.ts            PATH augmentation, command helpers, read-only sqlite helper
src/
  app/                 Next.js App Router (static export loaded by Electron)
  components/          Sidebar, Workspace, Composer, ContextPanel, HistoryView, ProjectsView,
                       ProvidersView, TerminalPanel, CommandPalette, CompareModal, HandoffModal, ...
  lib/store.ts         Zustand state, run-event pipeline, compare/handoff flows
  shared/types.ts      Shared TypeScript contracts
```

### Native execution adapters (verified against installed CLIs)
| Provider | Run command | Resume mechanism |
| --- | --- | --- |
| OpenCode | `opencode run --format json [--model] [--file] [--auto] <prompt>` | `--session <id>` |
| Codex | `codex exec --json [--model] <prompt>` | `codex exec --json resume <id>` |
| Antigravity | `agy -p --output-format stream-json [--model] [--effort] [--mode] [--sandbox] <prompt>` | `--conversation <id>` |
| Claude Code | `claude -p --output-format stream-json --verbose [--model] <prompt>` | `--resume <id>` |
| Gemini CLI | `gemini -p --output-format stream-json [--model] <prompt>` | `--resume <id>` |
| Aider | `aider --message <prompt> --no-auto-commits --yes [--model]` | not supported (read-only history) |
| Cursor CLI | `cursor-agent -p --output-format stream-json [--model] <prompt>` | `--resume <id>` |
| Custom CLI | configured executable with prompt on stdin | not supported |

Each adapter is independent, and binary detection checks both `PATH` and common install locations (`~/.local/bin`, `~/.gemini/bin`, `~/.opencode/bin`, etc.) so GUI-launched Electron apps can find tools.

### Honest limitations
- **Cursor**: no public conversation history interface — history import is unavailable.
- **Aider**: non-interactive sessions cannot be resumed — imported history is read-only.
- **Antigravity**: the protobuf conversation DBs are never touched; import reads conversation summaries and transcript logs only.
- Token/context usage is shown only when the CLI reports it.
- Authentication status is inferred from presence of provider credential files; secrets are never read into logs or UI.

## Development

Requirements: Node.js 22+, macOS/Linux/Windows.

```bash
npm install
npm run dev       # Next.js dev server + Electron
# or
npm run build     # static Next export + Electron bundles
npm start         # build and launch Electron
npm run typecheck # tsc --noEmit
npm run package   # electron-builder unpacked app
```

Workspace data (projects, preferences, local conversations, pinned/archived state, logs) is stored in Electron's `userData` directory (`~/Library/Application Support/MultiAgent` on macOS) as `workspace-store.json`.

## Privacy & safety
- No credentials or API keys are stored by MultiAgent; provider auth remains in each CLI's native store.
- Logs contain stderr diagnostics with secrets never intentionally captured; provider password/API-key fields are not logged.
- History readers open provider stores read-only and never modify or bypass provider security.
- Imported conversations retain raw provider metadata alongside the normalized representation, so no fidelity is lost.

## License
MIT
