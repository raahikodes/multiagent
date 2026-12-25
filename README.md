# MultiAgent — Unified AI Agent Workspace

A production-oriented desktop command center for **locally installed AI coding agent CLIs**. Instead of switching between terminal windows and separate apps, MultiAgent gives you one polished light/dark interface for OpenCode, Codex, Antigravity, Claude Code, Gemini CLI, Aider, Cursor CLI and any custom CLI you register — while preserving each tool's native authentication, configuration, capabilities and conversation history.

> MultiAgent does **not** reimplement models or agent runtimes. It drives the real CLI binaries installed on your machine and reads their native history stores (read-only). The interface uses the original MultiAgent visual language (violet→cyan gradient accents, colored provider glyph tiles, soft elevated cards, right context panel open by default) adapted into a light theme, while keeping the provider-tab arrangement in the left rail: provider icon tabs + active provider summary on top, secondary nav row, then searchable provider history.

![stack](https://img.shields.io/badge/Electron-45-47848F) ![stack](https://img.shields.io/badge/Next.js-16-black) ![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/TypeScript-5-3178c6) ![stack](https://img.shields.io/badge/Tailwind-3-38bdf8)

## Design system — Multica style guide

The app adopts Multica's design tokens and UI conventions:
- **Fonts**: `Inter Variable` for all UI/display/label text; `Geist Mono Variable` for code, paths, terminal and mono labels (both bundled locally for offline use).
- **Icons**: `lucide-react` line icons (2px stroke) at Multica sizes — 16px standard (`size-4`), 15px compact actions, 14px inline/tree, 12–13px dense; provider brand logos at 14px in the rail (same as Multica's `h-3.5 w-3.5`).
- **Color tokens**: Multica light palette — page canvas `oklch(98.8% 0 0)`, shell/sidebar `oklch(96.44% .0013 286.375)`, white surfaces, borders `oklch(92% .004 286.32)`, foreground `oklch(14.1% .005 285.823)`, muted `oklch(50.5% .016 285.938)`; primary buttons dark zinc `oklch(21% .006 285.885)`; brand blue `oklch(56.08% .1945 256.41)` for logo/focus accents; Multica success `oklch(55% .16 145)`, warning and destructive tokens.
- **Radii & type scale**: 8px base controls/buttons, 12px cards, 4px chips; body 14/20, label 13/18, caption 12/16, micro 11/15; Inter 500/600 weights for labels and titles.
- **Terminal**: zinc dark surface `oklch(21% .006 285.885)` (#27272a), Geist Mono, brand-blue prompt and Run action.

## UI layout (matched to multiagent_shell.html · multiagent_projects.html · multiagent_modern_workspace.html)

All three attached designs use the same Inter typography (Geist Mono for code), 44px top bar, 264px provider rail, 5-tab icon nav, right inspector card stack and light blue token set. The app follows them as-is:

### Top bar
44px white bar: blue `layers` brand mark + **MultiAgent**, project + branch chip, green `N CLIs ready` pill; ghost actions search / sync / history / folder / hub / shell / divider / `dock_to_right` inspector toggle / add CLI. Native traffic lights are hidden until hover so the bar starts flush left like the mock.

### Left rail (264px)
- Provider icon strip (24px exact SVG logos) + active provider summary.
- 5-tab icon-only nav strip: Chat, History, Projects, Agents, Shell.
- Contextual left rail per section: **Chat** shows `All Chats` across every provider as a flat list (chat name + last edited time); **Projects** shows the **active agent’s chats** grouped by their real provider project with counts (switching agent tabs switches the project list), a filter, per-group collapse/expand (persisted in `localStorage`) and a collapse-all/expand-all toggle, with **all Multica agent workspaces grouped under one `Multica` group**; **History** shows `History Sources` (providers, chat counts, install status); **Agents/Providers** shows provider-scoped history with filter + New session. Sync footer on all non-shell views.
- **Right-click menu** on any project heading or chat row: **Rename** (inline dialog, no `window.prompt`) and **Delete** (always asks for confirmation). Project aliases, chat title overrides and hidden chats are stored in workspace preferences (`projectAliases`, `conversationTitles`, `hiddenConversations`); provider history stores are never modified. Local chats are permanently removed from the local store; imported chats are hidden from MultiAgent (the original CLI history stays intact). Deleting a project group hides its chats and, when it is a registered workspace, unregisters that workspace (files on disk untouched).
- The rail is **drag-resizable** (208–420px, edge handle, double-click resets to 264px, persisted in `preferences.sidebarWidth`) and collapse/expand is available from the title bar (`⌘B`) as well as the collapsed rail.
- Shell mode: `OPENED TERMINALS` header + count + add button, live terminal rows (title, cwd, PID), footer `N shells active · /bin/zsh`.

### Chat workspace
- Session header: title, rounded pill `opencode · v2.6.4`, icon-only **w-6 h-6** view switcher (Chat / Code Diff / Code Editor) without outer border (active white pill).
- Empty state: 40px icon box, headline-lg `Start a session with OpenCode`, Material starter icons (`account_tree`, `bug_report`, `rate_review`, `add_circle`) in 2×2 chips.
- Composer: modern card with model selector first in bottom toolbar, approvals/mode selector, `@file`, `/skill`, **previous / next prompt** (`turn_left` / `turn_right`) history buttons, context quota and send button.
- Chat stream: user bubbles right aligned, agent header with 20px avatar, tool timeline with left border and check circles, reasoning blocks, markdown, diff card.

### Shell workspace (terminal)
- Real multi-terminal PTY workspace with mock styling: tab header (top blue border active tab, `+`), clear & split buttons, quick-run chips (`opencode`, `agy`, `git status`, `npm run build` from real package scripts), `pid · zsh 5.9`.
- Dark inverse terminal card (`#213145`) with a **styled zsh prompt** (`~/path (branch*) $`), real command output and the mock's bottom `$ Type a command… [Run]` interactive bar.
- First auto-opened shell runs real `opencode --version && agy --version` and `git status -s` on startup so it looks like the mock with live data.
- Multiple terminals, tabs, close, split view, and persistence across views.

### Projects & Workspaces (matched to multiagent_projects.html, Git-optional)
- Section header `Projects & Workspaces` + project count pill, Rescan and Add project buttons.
- Project filter input + All / Git repos / Folders segments — projects are **not assumed to be code or Git repositories**.
- Active workspace card adapts to the project type: Git repos show Branch + Working tree + View Diff; plain folders show Type “Local folder” and an Open Folder action instead of diff/git stats.
- Projects 2-col grid (active highlight; Git branch chip for repos or a `Folder` pill + “Not a Git repository” for plain folders; clean/changed status only for repos; updated time; hover Edit/Remove); Add/Edit modal. The title-bar project chip only shows a branch for Git repos.

### Right inspector (304px, tabbed)
The right panel has two dedicated tabs that preserve their state while switching:
- **Context**: **Project & Workspace** (name/path; for Git repos branch + working tree, for plain folders Type “Local folder” + Version control “Not initialized”), **Context Usage** (tokens bar + model/provider), **Agent Activity**, **Execution Logs** in chat/projects views; **Shell Environment** and **Active Processes** in Shell view.
- **Source Control** (VS Code-style, full-height panel; for a plain folder it shows a friendly Folder empty state with **Open Folder** and **Initialize Git** instead of an error):
  - Header actions: refresh status, fetch, pull, push, synchronize, more actions.
  - Repository row with Git pill and repository switcher when multiple projects are registered; current-branch row with branch dropdown (local + remote branches, switch, create, rename, delete).
  - Multiline commit message (draft preserved per repository across tab/provider switches) with ✨ Generate (deterministic message from real staged changes), split **Commit** button + dropdown (Commit, Stage All & Commit, Commit & Push, Amend Last Commit), `⌘/Ctrl+Enter`, and validation hints.
  - **Merge Conflicts** section with per-file Accept Current / Accept Incoming / Mark Resolved (confirmations before overwriting).
  - **Staged Changes** and **Changes** grouped by directory with file icon, name, status `M/A/D/U/R/C`, hover actions Open / Discard / Stage / Unstage, stage-all / unstage-all / discard-all, and a right-click context menu.
  - **Commits** with author, relative date and short SHA, clicking opens commit details in the main diff viewer, and “Load older commits” lazy pagination.
  - Collapsible **Incoming Changes**, **Outgoing Changes**, **Stashes** (push with message, apply, pop, drop), **Branches**, **Tags**, **Remotes** sections plus a branch / ahead / behind status footer.
  - Real-time updates via a debounced filesystem watcher (work tree + git dir, including linked worktrees) with no polling.

### Code Diff viewer & Editor
- Dedicated **DiffViewer** opens in the main workspace for working tree, unstaged, staged, or commit diffs.
- Side-by-side (split) and inline layouts, line numbers, green/red added/removed lines, hunk headers with **Stage Hunk / Unstage Hunk** partial-staging actions, file-level **Stage File / Unstage File**, and changed-file navigation (sidebar, file dropdown, previous/next buttons).
- Handles new, deleted, renamed and binary files; large diffs render progressively (initial window + “Show more lines”) and are capped in the main process.
- Commit details header shows subject, author, email, relative date and SHA; Editor opens any file, Save/Discard with `⌘S`, dirty badge.

## Appearance

- **Light and dark themes** built on the Multica zinc token system: all surfaces, borders, text, brand blue, status/diff colors resolve through CSS variables, and `.dark` on `<html>` remaps them (with no flash on launch via a pre-paint script).
- Toggle with the sun/moon button in the title bar, the command palette (`⌘K` → “Switch to dark mode”), or `⌘⇧L`. The choice is persisted in `preferences.theme`.
- The left rail remembers which section you were in: opening a chat from **Projects** or **History** keeps that rail open and just shows the conversation in the main area.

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
| `⌘⇧L` | Toggle light / dark mode |
| `⌘S` in editor | Save file |
| `⌘⏎` in commit message | Commit staged changes |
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
    git.ts             Async Git service: status, diff modes, staging/hunk staging, discard, commit,
                       branches, fetch/pull/push/sync, history, commit details, stashes, tags, remotes, conflicts
    gitWatch.ts        Debounced repository watcher (work tree + git dir, linked worktrees, no polling loops)
    files.ts           File tree, project search, safe project file read/write
    store.ts           JSON workspace store (projects, prefs, custom providers, local chats, logs)
src/
  app/                 Next.js App Router + Tailwind design tokens + inlined fonts
  components/          TitleBar, LeftRail, Workspace, Composer, InspectorPanel, SourceControlPanel,
                       DiffViewer, HistoryView, ProjectsView, ProvidersView, ShellView, CommandPalette,
                       CompareModal, HandoffModal, AddCliModal, ProviderLogo
  lib/store.ts         Zustand state, run-event pipeline, compare/handoff flows
  shared/types.ts      Shared TypeScript contracts
```

### Source Control / Git service (`electron/lib/git.ts` + IPC `git:*`)
All commands run asynchronously through `child_process.execFile` with argv arrays (no shell, no arbitrary command execution), `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0` and friendly auth/network errors. Every IPC handler first verifies the directory is a **registered project** so the renderer cannot point git at an arbitrary path. Supported operations: state/repo detection, initializing Git in a plain project folder (`git:init`, confirmation in UI), `working | unstaged | staged | commit` diffs, stage/unstage (file or hunks via `git apply --cached [--reverse]` with a temp patch), discard file/all (with confirmation), commit/amend/stage-all, generated commit message from staged diff, branches (list/create/rename/switch/delete, remote tracking), fetch/pull/push/sync, paginated history, commit details, stashes, tags, remotes, conflict resolution (ours/theirs/mark) and repository watching. `npm run test:git` bundles and runs 17 integration tests against real temporary Git repositories (including push/pull with a bare remote, merge conflicts, partial staging, discard, stashes, error/auth handling and watcher behavior).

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
- Source Control does not manage worktrees/remotes mutations (add/remove remote, worktree add) from the UI; it operates on whatever repository/worktree is registered as the active project. Remote fetch/push rely on your system git credentials (no interactive prompt).
- The generated commit message is a deterministic summary of the staged diff (changed files, status counts, +/- stats) — it never starts an agent session or network call on its own.

## Development
```bash
npm install
npm run dev       # Next.js dev server + Electron
npm run build     # static Next export + Electron bundles
npm start         # build and launch Electron
npm run typecheck # tsc --noEmit
npm run test:git  # Git service integration tests (temporary real repositories)
npm run package   # electron-builder unpacked app
```
Workspace data lives in Electron `userData` (`~/Library/Application Support/multiagent/workspace-store.json`). Provider stores are only read.

## License
MIT
