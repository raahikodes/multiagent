export type ProviderId =
  | "opencode"
  | "codex"
  | "antigravity"
  | "claude"
  | "gemini"
  | "aider"
  | "cursor"
  | "custom";

export interface ProviderCapabilities {
  streaming: boolean;
  resume: boolean;
  modelSelection: boolean;
  reasoningEffort: boolean;
  approvals: boolean;
  sandbox: boolean;
  attachments: boolean;
  history: boolean;
  interactiveTerminal: boolean;
  compare: boolean;
}

export interface ProviderStatus {
  id: ProviderId;
  name: string;
  tagline: string;
  color: string;
  glyph: string;
  custom?: boolean;
  installed: boolean;
  version: string | null;
  executable: string;
  resolvedPath: string | null;
  configPath: string | null;
  configExists: boolean;
  authStatus: "authenticated" | "not-authenticated" | "unknown" | "not-required";
  historyAvailable: boolean;
  historyLocation: string | null;
  historyCount: number;
  capabilities: ProviderCapabilities;
  models: { id: string; label: string }[];
  efforts: string[];
  limitations: string[];
  lastChecked: string | null;
  health: "healthy" | "degraded" | "missing" | "error";
  lastError?: string | null;
  docsUrl?: string | null;
  integrationLogs: string[];
}

export interface TokenUsage {
  input?: number;
  output?: number;
  reasoning?: number;
  cacheRead?: number;
  cacheWrite?: number;
  total?: number;
}

export interface ToolCall {
  id: string;
  name: string;
  status?: "pending" | "running" | "completed" | "error";
  input?: string;
  output?: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: number;
  reasoning?: string;
  toolCalls?: ToolCall[];
  tokens?: TokenUsage;
  model?: string;
  raw?: unknown;
}

export interface Conversation {
  id: string;
  providerId: ProviderId;
  nativeId: string;
  title: string;
  projectPath: string | null;
  directory: string | null;
  createdAt: number;
  updatedAt: number;
  model: string | null;
  tokens: TokenUsage;
  messageCount: number;
  preview: string;
  favorite: boolean;
  archived: boolean;
  resumable: boolean;
  source: "imported" | "local";
  local?: LocalConversation;
  raw?: unknown;
}

export interface RunOptions {
  model?: string;
  effort?: string;
  mode?: string;
  sandbox?: boolean;
  approval?: string;
  resumeSessionId?: string;
  cwd: string;
  files?: string[];
  title?: string;
  extraContext?: string;
}

export interface RunEvent {
  runId: string;
  providerId: ProviderId;
  type:
    | "start"
    | "status"
    | "delta"
    | "reasoning"
    | "tool"
    | "result"
    | "session"
    | "stderr"
    | "error"
    | "exit";
  text?: string;
  tool?: ToolCall;
  sessionId?: string;
  model?: string;
  tokens?: TokenUsage;
  code?: number;
  raw?: unknown;
}

export interface Project {
  id: string;
  name: string;
  directory: string;
  preferredProvider: ProviderId;
  instructions: string;
  vcs: { isRepo: boolean; branch: string | null; remote: string | null; dirty: boolean; changes: string[] };
  createdAt: number;
  updatedAt: number;
}

export interface LocalConversation {
  id: string;
  providerId: ProviderId;
  nativeId: string | null;
  title: string;
  projectPath: string;
  model: string | null;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  tokens: TokenUsage;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  executable: string;
  historyPath?: string;
}

export interface AppStoreData {
  projects: Project[];
  preferences: {
    customExecutables: Partial<Record<ProviderId, string>>;
    customProviders?: CustomProviderConfig[];
    favorites: Record<string, boolean>;
    archived: Record<string, boolean>;
    /** Local display titles for chats (never rewrites provider history). */
    conversationTitles?: Record<string, string>;
    /** Chats deleted/hidden inside MultiAgent (original CLI history stays untouched). */
    hiddenConversations?: Record<string, boolean>;
    /** Custom display names for project groups, keyed by group key/path. */
    projectAliases?: Record<string, string>;
    hiddenProviders: ProviderId[];
    activeProjectId: string | null;
    defaultProvider: ProviderId;
    sidebarCollapsed: boolean;
    sidebarWidth?: number;
    theme?: "light" | "dark";
  };
  localConversations: LocalConversation[];
  logs: { providerId: ProviderId; at: number; line: string }[];
}

export interface GitFileChange {
  path: string;
  origPath?: string;
  /** M modified, A added, D deleted, U untracked, R renamed, C conflict */
  status: string;
}

export interface GitState {
  isRepo: boolean;
  repoRoot: string;
  repoName: string;
  branch: string;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: boolean;
  staged: GitFileChange[];
  unstaged: GitFileChange[];
  conflicts: GitFileChange[];
  additions: number;
  deletions: number;
  hasHead: boolean;
  /** merge / rebase / cherry-pick / revert / bisect when an operation is in progress */
  operation: string | null;
  remotes: number;
  error?: string;
}

export interface GitOperationResult {
  ok: boolean;
  error?: string;
  message?: string;
  output?: string;
}

export interface GitBranch {
  /** Local branch name, or full remote ref (e.g. origin/feature) for remote branches. */
  name: string;
  /** Short display name without remote prefix. */
  displayName?: string;
  remote?: string;
  isRemote: boolean;
  current: boolean;
  sha?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  gone?: boolean;
  date?: string;
  subject?: string;
}

export interface GitBranchesResult {
  current: string;
  detached: boolean;
  local: GitBranch[];
  remote: GitBranch[];
  error?: string;
}

export interface GitCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  email: string;
  date: string;
  refs?: string;
  parents?: string[];
}

export interface GitCommitFile {
  path: string;
  oldPath?: string;
  status: string;
  additions: number;
  deletions: number;
}

export interface GitHistoryResult {
  commits: GitCommit[];
  hasMore: boolean;
  error?: string;
}

export interface GitCommitDetails extends GitCommit {
  body: string;
  parents: string[];
  files: GitCommitFile[];
  diff: DiffResult;
}

export interface GitStash {
  ref: string;
  index: number;
  message: string;
  date?: string;
}

export interface GitTag {
  name: string;
  sha?: string;
  date?: string;
  subject?: string;
}

export interface GitRemote {
  name: string;
  url: string;
  pushUrl?: string;
  kind?: "fetch" | "push";
}

export interface GitIncomingOutgoing {
  incoming: GitCommit[];
  outgoing: GitCommit[];
  upstream: string | null;
  ahead: number;
  behind: number;
}

export type GitDiffMode = "working" | "unstaged" | "staged" | "commit";

export interface GitDiffOptions {
  mode?: GitDiffMode;
  path?: string;
  commit?: string;
  context?: number;
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileTreeNode[];
}

export interface SearchMatch {
  path: string;
  line: number;
  text: string;
}

export interface PackageScript {
  name: string;
  command: string;
}

export interface ShellInfo {
  shell: string;
  shellName: string;
  shellVersion: string;
  node: string;
  platform: string;
}

export interface DiffLine {
  type: "add" | "del" | "ctx" | "hunk" | "meta";
  text: string;
  oldNo?: number;
  newNo?: number;
  /** 1-based hunk number within the file, for partial staging. */
  hunk?: number;
}

export interface DiffFile {
  path: string;
  oldPath?: string;
  status?: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  untracked?: boolean;
  binary?: boolean;
  truncated?: boolean;
}

export interface DiffResult {
  files: DiffFile[];
  additions: number;
  deletions: number;
  isRepo: boolean;
  mode?: GitDiffMode;
  branch?: string;
  commit?: string;
  error?: string;
}

export interface GlobalSearchResult {
  conversations: Conversation[];
  projects: Project[];
  messages: { conversation: Conversation; message: Message }[];
}

export interface ProviderInputSchema {
  label: string;
  placeholder?: string;
  options?: string[];
}

export interface DetectedProviderResult {
  status: ProviderStatus;
}
