"use client";

import { useId } from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  ArrowUpRight,
  Bot,
  Cloud,
  CloudDownload,
  CloudUpload,
  Braces,
  Bug,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  Clock,
  Code,
  Columns2,
  Copy,
  CornerUpLeft,
  CornerUpRight,
  Download,
  Ellipsis,
  Eraser,
  FileCode2,
  FileDiff,
  FileText,
  Folder,
  FolderGit2,
  FolderHeart,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Hash,
  History,
  Image as ImageIcon,
  Info,
  KeyRound,
  Layers,
  LoaderCircle,
  MemoryStick,
  MessageSquare,
  MessageSquareText,
  Minus,
  Moon,
  Network,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCcw,
  RefreshCw,
  Repeat2,
  Rows2,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  SquarePen,
  SquareTerminal,
  Tag,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

const LUCIDE_MAP: Record<string, LucideIcon> = {
  account_tree: Network,
  add: Plus,
  cloud: Cloud,
  cloud_download: CloudDownload,
  cloud_upload: CloudUpload,
  commit: GitCommitHorizontal,
  dock_to_left: PanelLeftClose,
  download_for_offline: ArrowDownToLine,
  folder_git: FolderGit2,
  unfold_less: ChevronsDownUp,
  unfold_more: ChevronsUpDown,
  label: Tag,
  merge: GitMerge,
  chevron_left: ChevronLeft,
  pull: ArrowDownToLine,
  push: ArrowUpFromLine,
  sync_alt: RefreshCcw,
  view_agenda: Rows2,
  warning: TriangleAlert,
  add_circle: CirclePlus,
  archive: Archive,
  arrow_forward: ArrowRight,
  arrow_upward: ArrowUp,
  attach_file: Paperclip,
  auto_awesome: Sparkles,
  bolt: Zap,
  bug_report: Bug,
  chat_bubble: MessageSquare,
  check: Check,
  check_circle: CircleCheck,
  chevron_right: ChevronRight,
  close: X,
  code: Code,
  compare_arrows: ArrowLeftRight,
  content_copy: Copy,
  create_new_folder: FolderPlus,
  delete: Trash2,
  delete_sweep: Eraser,
  description: FileText,
  difference: FileDiff,
  dock_to_right: PanelRight,
  done_all: CheckCheck,
  download: Download,
  edit: Pencil,
  edit_note: SquarePen,
  edit_square: SquarePen,
  error: CircleAlert,
  expand_less: ChevronUp,
  expand_more: ChevronDown,
  folder: Folder,
  folder_copy: FolderSymlink,
  folder_open: FolderOpen,
  folder_special: FolderHeart,
  fork_right: GitBranch,
  history: History,
  hub: Bot,
  info: Info,
  keep: Pin,
  key: KeyRound,
  light_mode: Sun,
  dark_mode: Moon,
  layers: Layers,
  memory: MemoryStick,
  menu_open: PanelRight,
  more_horiz: Ellipsis,
  open_in_new: ArrowUpRight,
  progress_activity: LoaderCircle,
  rate_review: MessageSquareText,
  refresh: RefreshCw,
  remove: Minus,
  remove_done: CircleMinus,
  right_panel_close: PanelRightClose,
  save: Save,
  schedule: Clock,
  search: Search,
  settings: Settings,
  smart_toy: Bot,
  success: CircleCheck,
  data_object: Braces,
  html: FileCode2,
  image: ImageIcon,
  tag: Hash,
  tune: SlidersHorizontal,
  splitscreen_right: Columns2,
  stop: Square,
  swap_horiz: Repeat2,
  sync: RefreshCw,
  terminal: SquareTerminal,
  turn_left: CornerUpLeft,
  turn_right: CornerUpRight,
  undo: Undo2,
};

/**
 * Multica icon system: Lucide React line icons, 2px stroke, optical 16px default
 * (size-4), 14px (size-3.5) dense, 12px (size-3) micro. Keeps the Material-style
 * name API used across the app so every glyph stays a Lucide icon.
 */
export function Ms({
  name,
  className = "",
  filled = false,
  style,
  title,
}: {
  name: string;
  className?: string;
  filled?: boolean;
  style?: React.CSSProperties;
  title?: string;
}) {
  const Icon = LUCIDE_MAP[name] ?? Circle;
  const sizeMatch = className.match(/text-\[(\d+(?:\.\d+)?)px\]/);
  const size = sizeMatch ? Number(sizeMatch[1]) : 16;
  const cleaned = className.replace(/text-\[[\d.]+px\]/g, "").trim();
  const svg = (
    <Icon
      size={size}
      strokeWidth={2}
      className={`shrink-0 ${cleaned}`}
      style={style}
      fill={filled ? "currentColor" : "none"}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    />
  );
  return title ? (
    <span title={title} className="inline-flex shrink-0">
      {svg}
    </span>
  ) : (
    svg
  );
}

/** Provider brand logos (SVG, currentColor based) matching the MultiAgent mocks. */
export function ProviderLogo({
  id,
  name,
  className = "w-3.5 h-3.5",
}: {
  id: string;
  name?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  if (id === "opencode") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path fillRule="evenodd" clipRule="evenodd" d="M4 3h16v18H4V3zm3.5 3.5v11h9v-11h-9z" fill="currentColor" />
        <rect x="9.5" y="9" width="5" height="6" fill="currentColor" opacity="0.45" />
      </svg>
    );
  }
  if (id === "codex") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.896zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
      </svg>
    );
  }
  if (id === "antigravity") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`agy-s-${uid}`} x1="2" y1="20" x2="22" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3186FF" />
            <stop offset="50%" stopColor="#00B95C" />
            <stop offset="100%" stopColor="#FC413D" />
          </linearGradient>
        </defs>
        <path
          d="M12 3.2C9.7 3.2 8.2 5.4 6.7 9.6L3.4 18.8C2.9 20.1 3.9 21 5.1 20.4C6.9 19.4 8.2 17.5 9.3 14.9C10.2 12.8 11 11.4 12 11.4C13 11.4 13.8 12.8 14.7 14.9C15.8 17.5 17.1 19.4 18.9 20.4C20.1 21 21.1 20.1 20.6 18.8L17.3 9.6C15.8 5.4 14.3 3.2 12 3.2Z"
          fill={`url(#agy-s-${uid})`}
        />
      </svg>
    );
  }
  if (id === "claude") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.2l1.45 5.45 4.42-3.57-2.08 5.23 5.58-.53-4.63 3.3 4.63 3.3-5.58-.53 2.08 5.23-4.42-3.57L12 21.8l-1.45-5.45-4.42 3.57 2.08-5.23-5.58.53 4.63-3.3-4.63-3.3 5.58.53-2.08-5.23 4.42 3.57L12 2.2z"
          fill="#D97757"
        />
      </svg>
    );
  }
  if (id === "gemini") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`gem-s-${uid}`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4796E3" />
            <stop offset="100%" stopColor="#8E75FF" />
          </linearGradient>
        </defs>
        <path d="M12 2C12.3 7.6 16.4 11.7 22 12C16.4 12.3 12.3 16.4 12 22C11.7 16.4 7.6 12.3 2 12C7.6 11.7 11.7 7.6 12 2Z" fill={`url(#gem-s-${uid})`} />
      </svg>
    );
  }
  if (id === "aider") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3.5" stroke="#15803D" strokeWidth="1.8" />
        <path d="M8 15.5L12 8.5L16 15.5M9.5 13.5h5" stroke="#15803D" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5L20.5 7.4V16.6L12 21.5L3.5 16.6V7.4L12 2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function StatusBadge({
  tone = "secondary",
  children,
  className = "",
}: {
  tone?: "secondary" | "success" | "warning" | "error" | "neutral";
  children: React.ReactNode;
  className?: string;
}) {
  const tones: Record<string, string> = {
    secondary: "bg-light-secondary-container text-light-on-secondary-container",
    success: "bg-success-container text-on-success-container",
    warning: "bg-warning-container text-on-warning-container",
    error: "bg-light-error-container text-light-on-error-container",
    neutral: "bg-light-surface-container text-light-on-surface-variant",
  };
  return <span className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${tones[tone]} ${className}`}>{children}</span>;
}
