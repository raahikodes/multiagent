# MultiAgent — Unified AI Agent Workspace

A production-oriented desktop command center for **locally installed AI coding agent CLIs**. Instead of switching between terminal windows and separate apps, MultiAgent gives you one polished light-theme interface for OpenCode, Codex, Antigravity, Claude Code, Gemini CLI, Aider, Cursor CLI and any custom CLI you register — while preserving each tool's native authentication, configuration, capabilities and conversation history.

> MultiAgent does **not** reimplement models or agent runtimes. It drives the real CLI binaries installed on your machine and reads their native history stores (read-only). The interface uses the original MultiAgent visual language (violet→cyan gradient accents, colored provider glyph tiles, soft elevated cards, right context panel open by default) adapted into a light theme, while keeping the provider-tab arrangement in the left rail: provider icon tabs + active provider summary on top, secondary nav row, then searchable provider history.

![stack](https://img.shields.io/badge/Electron-45-47848F) ![stack](https://img.shields.io/badge/Next.js-16-black) ![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/TypeScript-5-3178c6) ![stack](https://img.shields.io/badge/Tailwind-3-38bdf8)

## UI layout (Shell workspace + VS Code inspector)

The app now launches directly into the **Shell workspace** exactly as in `multiagent_shell.html`: 44px top bar, 264px provider rail with `OPENED TERMINALS`, tabbed dark PTY terminal with bottom `$` command bar, quick-run chips, and the VS Code-style inspector on the right.

The interface follows `multiagent_shell.html` in light theme using the exact Material Symbols set, Inter + JetBrains Mono fonts, and provider logos:

### Top application bar (44px)
- `layers` icon in primary blue square + **MultiAgent**, project chip (`folder_open` project · branch), green `N CLIs ready` pill.
- Right ghost actions: search, sync, history, folder, hub, terminal, divider, `dock_to_right` inspector toggle, add CLI.

### Left sidebar (264px)
- Provider icon tabs (24px, exact SVG logos) + active provider summary (`OpenCode · opencode · v2.6.4`); live running dots.
- 5-tab icon-only nav strip: `chat_bubble` Chat, `history`, `folder_open` Projects, `hub` Agents, `terminal` Shell.
- **Chat mode**: New session (`⌘N`), filter input, `OPENCODE HISTORY` list imported from real local stores (OpenCode, Codex, Antigravity, Claude, Gemini, Aider), sync footer with history path.
- **Shell mode**: `OPENED TERMINALS` header + count badge + `+`; opened terminals list (live dot, title, cwd, pid); footer `N shells active · /bin/zsh`.

### Shell workspace (when Shell is active)
- Tab-based header with real terminal tabs (top primary border, live dot, close button), `+` new tab, Agent CLI launcher dropdown, clear (`delete_sweep`), split (`splitscreen_right`).
- Quick run strip for installed agents (`opencode`, `agy`), `git status`, and package scripts (`npm run build`), plus active `pid · zsh 5.9`.
- Dark inverse terminal surface (`#213145`) hosting real xterm.js PTY sessions; multiple terminals stay alive across views, tabs can be switched/closed, split view shows two live terminals side-by-side.

### Right VS Code-style inspector (376px, toggle via `dock_to_right`)
- **Activity bar**: Explorer, Search, Source Control (with red changes badge), Run and Debug, Extensions, settings.
- **Explorer**: Project & Workspace card, live project file tree with folder toggles and file-type icons, clicking any file opens it in the Edit tab; Shell Environment card (`/bin/zsh`, Node version, sandbox).
- **Search**: live project-wide text search with grouped results and highlighted matches; click to open in editor.
- **Source Control (matches attached VS Code screenshot in light theme)**: Repositories chip (`multiagent`, `main*`, `↑ahead ↓behind`, refresh), commit message box with ✨ generate-message, split **Commit** button (Commit / Stage All & Commit), collapsible **Staged Changes** and **Changes** trees with folder nesting and M/A/U/D/R statuses, hover actions (open file, discard, stage / unstage), right-click context menu (Open File, Stage Changes, Unstage Changes, Discard Changes, Copy Relative Path), stage/unstage all, discard all, and real `git add/restore/commit` mutations.
- **Run and Debug**: package.json npm scripts with play buttons (launch in a new terminal), installed agent CLI launchers, Active Processes list (click to focus terminal).
- **Extensions**: installed agent CLIs (enabled), available-but-not-installed providers, built-in Git / Terminal / Search / Explorer extensions.

### Workspace tabs
- Minimal header: session title + provider pill + Imported/Running chips, icon-only Chat / Code Diff / Code Editor switcher.
- Empty state: provider icon, heading, 4 slim starter chips.
- Chat: right-aligned user bubbles, agent header, tool-call timeline, reasoning blocks, markdown, inline working-tree diff card.
- Code Diff: real working-tree diff with +/- counts, coloured lines, Edit action.
- Code Editor: file picker (diff files + any file opened from Explorer), Save/Discard, dirty badge, `⌘S`.
- Bottom composer: textarea + **model selector first** in the toolbar, approvals/mode, effort, sandbox, `@file`, `/skill`, Compare, Handoff, context quota, send/stop icon button.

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
