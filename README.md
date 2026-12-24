# MultiAgent — Unified AI Agent Workspace

A production-oriented desktop command center for **locally installed AI coding agent CLIs**. Instead of switching between terminal windows and separate apps, MultiAgent gives you one polished light-theme interface for OpenCode, Codex, Antigravity, Claude Code, Gemini CLI, Aider, Cursor CLI and any custom CLI you register — while preserving each tool's native authentication, configuration, capabilities and conversation history.

> MultiAgent does **not** reimplement models or agent runtimes. It drives the real CLI binaries installed on your machine and reads their native history stores (read-only). The interface uses the original MultiAgent visual language (violet→cyan gradient accents, colored provider glyph tiles, soft elevated cards, right context panel open by default) adapted into a light theme, while keeping the provider-tab arrangement in the left rail: provider icon tabs + active provider summary on top, secondary nav row, then searchable provider history.

![stack](https://img.shields.io/badge/Electron-45-47848F) ![stack](https://img.shields.io/badge/Next.js-16-black) ![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/TypeScript-5-3178c6) ![stack](https://img.shields.io/badge/Tailwind-3-38bdf8)

## UI layout (MultiAgent light theme · clean tabs)

### Title bar
- MultiAgent wordmark, active project + git branch chip (click to manage projects).
- Green runtime badge (`Local $PATH · N CLIs ready`).
- Global search (`⌘K`), sync CLIs, unified history, projects, provider dashboard, terminal toggle, context-panel toggle and primary **Add CLI provider** (`+`) button.

### Clean tab design
- Provider tabs: slim single-row 28px icon tabs at the top of the left rail with colored provider glyph tiles and active white/border pill.
- View switcher: compact 28px icon-only Chat / Code Diff / Code Editor tabs in a subtle segmented container.
- Model selection lives in the **bottom composer toolbar**, alongside approvals/mode, effort, sandbox, @file, /skill, compare/handoff, context quota and the icon-only send button.

### Left rail (256px)
- **Provider icon tabs** with official logos (OpenCode, Codex, Antigravity, Claude), status dots for running/not-installed tasks and a CLI count badge.
- Active provider summary (`name` + `executable · version`).
- Secondary navigation: Chat / History / Projects / Providers / Shell.
- **Provider history list**: searchable sessions for the active provider (title, project/branch, relative time, pinned/running indicators), "New session" action.
- Footer with sync timestamp and provider history/config path.

### Main workspace
- **Session header**: conversation title, provider pill, imported-history/running badges, live native CLI command preview, and the **view switcher**: Live Chat / Code Diff / Edit Code.
- **Feature strip**: model selector, approvals or Antigravity mode selector, reasoning effort, sandbox toggle, `AGENTS.md` indicator, MCP & Skills pills, Compare and Handoff actions, context-window usage.
- **Live Chat**: right-aligned user bubbles, Codex-style agent responses with tool-call timelines (expandable input/output), reasoning blocks, markdown + code cards, streaming cursor, inline working-tree diff card with "View full diff" / "Edit file", plus explicit **Continue with another agent** / **Compare** actions.
- **Code Diff**: real git working-tree diff (tracked + untracked files) with per-file cards, +/- totals, hunk and line colouring, refresh and "Edit in workspace".
- **Edit Code**: file picker across changed files, syntax-neutral monospace editor, unsaved-changes badge, Discard and Save changes (`⌘S`) writing directly to the local worktree with path-traversal guards.
- **Composer**: `@file` attachments, `/skill` prompt templates, Run command (opens shell terminal), Compare, Handoff, and primary **Run prompt** / Stop button.

### Unified History screen
- Imports existing conversations from each provider's native storage, read-only:
  - OpenCode — `~/.local/share/opencode/opencode.db` (`session_v2`, `session_message`, `session_part`)
  - Codex — `~/.codex/sessions/**/rollout-*.jsonl(.zst)` (zstd decompressed read-only)
  - Antigravity — `~/.gemini/antigravity-cli/conversation_summaries.db` + per-conversation transcripts
  - Claude Code — `~/.claude/projects/*/*.jsonl`
  - Gemini CLI — `~/.gemini/tmp/*/chats/*.json`
  - Aider — `~/.aider.chat.history.md` + project `.aider.chat.history.md`
  - Cursor CLI — explicitly unsupported (no public history interface; shown as a limitation, never fabricated)
- Search titles, message content and projects; filter by provider/project/pinned/archived; sort; date grouping; pin, archive, delete local conversations; resume-capable badges.

### Projects, Providers & Add CLI
- **Projects**: directory picker, git branch/remote/status, preferred agent, instructions, per-agent launch chips, associated-conversations modal.
- **Providers dashboard**: install/version/auth/config/executable/history/capabilities/health per provider, detect & verify, configure executable path, open config, integration logs, docs, launch interactive CLI, remove custom providers.
- **Add CLI Provider modal**: register any local CLI (display name, executable, optional history path) as a new tab. Prompts are sent on stdin; history adapters apply to built-in providers.
- **Terminal**: real PTY (xterm.js + `@lydell/node-pty`, fallback child_process), light chrome, multiple tabs, drag-resize, agent sessions clearly labelled.
- **Context panel** (toggle): project/git info, modified & referenced files, context usage, model/session IDs, agent activity, execution logs, pin/archive.
- **Compare modal**: run the same prompt in parallel across selected agents and view responses side by side.
- **Handoff modal**: explicit-context continuation in another agent (project dir + trimmed transcript + instructions).

## Shortcuts
| Shortcut | Action |
| --- | --- |
| `⌘K` | Global search / command palette |
| `⌘N` | New session |
| `⌘1`–`⌘8` | Switch provider tab |
| `⌘B` | Collapse sidebar |
| `⌘⇧B` | Toggle context panel |
| `⌘`` ` | Toggle terminal |
| `⌘⇧H` / `⌘⇧P` / `⌘⇧A` | History / Projects / Providers |
| `⌘S` in editor | Save file |
| `Esc` | Close modal / cancel running agent |

## Architecture

```
electron/
  main.ts              Window, menus, IPC, custom-provider & file/diff handlers
  preload.ts           contextBridge API (window.multiagent)
  lib/
    providers.ts       Provider registry, dynamic custom defs, detection, native CLI arg builders
    history.ts         Read-only history adapters + normalized Conversation/Message model
    runner.ts          CLI execution manager: spawn, NDJSON parsing, tool events, cancel, logs
    terminal.ts        PTY sessions (node-pty + fallback)
    files.ts           Git unified-diff parser, safe project file read/write
    store.ts           JSON workspace store (projects, prefs, custom providers, local chats, logs)
src/
  app/                 Next.js App Router + Tailwind design tokens + inlined fonts
  components/          TitleBar, LeftRail, Workspace, Composer, ContextPanel, HistoryView,
                       ProjectsView, ProvidersView, TerminalPanel, CommandPalette,
                       CompareModal, HandoffModal, AddCliModal, ProviderLogo
  lib/store.ts         Zustand state, run-event pipeline, compare/handoff flows
  shared/types.ts      Shared TypeScript contracts
```

### Native execution adapters
| Provider | Run command | Resume mechanism |
| --- | --- | --- |
| OpenCode | `opencode run --format json [--model] [--file] [--auto] <prompt>` | `--session <id>` |
| Codex | `codex exec --json [--model] <prompt>` | `codex exec --json resume <id>` |
| Antigravity | `agy -p --output-format stream-json [--model] [--effort] [--mode] [--sandbox] <prompt>` | `--conversation <id>` |
| Claude Code | `claude -p --output-format stream-json --verbose [--model] <prompt>` | `--resume <id>` |
| Gemini CLI | `gemini -p --output-format stream-json [--model] <prompt>` | `--resume <id>` |
| Aider | `aider --message <prompt> --no-auto-commits --yes [--model]` | not supported (read-only history) |
| Cursor CLI | `cursor-agent -p --output-format stream-json [--model] <prompt>` | `--resume <id>` |
| Custom CLI | configured executable, prompt on stdin | not supported |

### Honest limitations
- **Cursor**: no public conversation history interface — import unavailable.
- **Aider**: non-interactive sessions cannot be resumed — history read-only.
- **Antigravity**: protobuf conversation DBs are never modified; import reads summaries + transcript logs.
- Custom CLIs: prompt via stdin; history path is stored for reference but only built-in adapters import history.
- Token/context usage appears only when the CLI reports it.
- Authentication is inferred from presence of credential files; secrets are never logged or displayed.

## Development
```bash
npm install
npm run dev       # Next.js dev server + Electron
npm run build     # static Next export + Electron bundles
npm start         # build and launch Electron
npm run typecheck # tsc --noEmit
npm run package   # electron-builder unpacked app
```
Workspace data lives in Electron `userData` (`~/Library/Application Support/multiagent/workspace-store.json`). Provider stores are only read.

## License
MIT
