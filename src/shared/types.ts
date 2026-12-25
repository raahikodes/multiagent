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
  vcs: { branch: string | null; remote: string | null; dirty: boolean; changes: string[] };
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
    hiddenProviders: ProviderId[];
    activeProjectId: string | null;
    defaultProvider: ProviderId;
    sidebarCollapsed: boolean;
    theme?: "light" | "dark";
  };
  localConversations: LocalConversation[];
  logs: { providerId: ProviderId; at: number; line: string }[];
}

export interface GitFileChange {
  path: string;
  origPath?: string;
  status: string;
}

export interface GitState {
  isRepo: boolean;
  repoName: string;
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: boolean;
  staged: GitFileChange[];
  unstaged: GitFileChange[];
  additions: number;
  deletions: number;
  error?: string;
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
}

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  untracked?: boolean;
  binary?: boolean;
}

export interface DiffResult {
  files: DiffFile[];
  additions: number;
  deletions: number;
  isRepo: boolean;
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
