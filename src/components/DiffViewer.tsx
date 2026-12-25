"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import { Ms } from "./ProviderLogo";
import { shortPath } from "@/lib/format";
import { fileIcon, fileTextCls, gitRelativeTime, statusBadgeCls, statusCls, statusLabel, statusTitle } from "@/lib/gitUi";
import type { DiffFile, DiffLine, DiffResult, GitCommitDetails, GitDiffMode } from "@/shared/types";

type SplitRow =
  | { kind: "hunk"; text: string; hunk?: number; key: string }
  | { kind: "meta"; text: string; key: string }
  | { kind: "pair"; left?: DiffLine; right?: DiffLine; key: string };

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  let seq = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.type === "hunk") {
      rows.push({ kind: "hunk", text: l.text, hunk: l.hunk, key: `h${seq++}` });
      i++;
      continue;
    }
    if (l.type === "meta") {
      rows.push({ kind: "meta", text: l.text, key: `m${seq++}` });
      i++;
      continue;
    }
    if (l.type === "ctx") {
      rows.push({ kind: "pair", left: l, right: l, key: `c${seq++}` });
      i++;
      continue;
    }
    // Collect a contiguous run of deletions/additions and align them into pairs.
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && (lines[i].type === "del" || lines[i].type === "add")) {
      if (lines[i].type === "del") dels.push(lines[i]);
      else adds.push(lines[i]);
      i++;
    }
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k++) rows.push({ kind: "pair", left: dels[k], right: adds[k], key: `p${seq++}` });
  }
  return rows;
}

interface Props {
  directory: string;
  mode: GitDiffMode;
  diff: DiffResult | null;
  commit: GitCommitDetails | null;
  loading: boolean;
  error?: string | null;
  targetPath?: string;
  focusedPath: string | null;
  onFocusPath: (path: string | null) => void;
  onRefresh: () => void;
  onEditFile: (path: string) => void;
  onStageHunk: (path: string, hunk: number, stage: boolean) => void;
  onStageFile: (path: string, stage: boolean) => void;
  hunkBusy: string | null;
}

const INITIAL_LINES = 600;
const LINE_STEP = 600;

export function DiffViewer({
  directory,
  mode,
  diff,
  commit,
  loading,
  error,
  targetPath,
  focusedPath,
  onFocusPath,
  onRefresh,
  onEditFile,
  onStageHunk,
  onStageFile,
  hunkBusy,
}: Props) {
  const viewMode = useApp((s) => s.diffViewMode);
  const setDiffViewMode = useApp((s) => s.setDiffViewMode);
  const [visibleLines, setVisibleLines] = useState(INITIAL_LINES);

  const files = useMemo(() => diff?.files ?? [], [diff]);
  const focusedIndex = Math.max(
    0,
    files.findIndex((f) => f.path === focusedPath),
  );
  const file: DiffFile | undefined = files.find((f) => f.path === focusedPath) ?? files[0];

  useEffect(() => {
    setVisibleLines(INITIAL_LINES);
  }, [file?.path]);

  // Keep the focused file valid when the file list changes (e.g. after staging a hunk/file).
  useEffect(() => {
    if (!files.length) return;
    if (focusedPath && files.some((f) => f.path === focusedPath)) return;
    const hit = targetPath ? files.find((f) => f.path === targetPath || f.oldPath === targetPath) : undefined;
    onFocusPath((hit ?? files[0]).path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, focusedPath, targetPath]);

  const pickFile = (idx: number) => {
    if (!files.length) return;
    const next = files[(idx + files.length) % files.length];
    if (next) onFocusPath(next.path);
  };

  const shownLines = useMemo(() => (file ? file.lines.slice(0, visibleLines) : []), [file, visibleLines]);
  const splitRows = useMemo(() => (viewMode === "split" ? buildSplitRows(shownLines) : []), [shownLines, viewMode]);

  const title =
    mode === "staged" ? "Staged Changes" : mode === "unstaged" ? "Changes" : mode === "commit" ? (commit?.subject ?? "Commit") : "Working Tree Diff";

  const canHunkStage = mode === "unstaged";
  const canHunkUnstage = mode === "staged";

  const hunkAction = (hunkNumber?: number) => {
    if (!file || !hunkNumber) return null;
    if (!canHunkStage && !canHunkUnstage) return null;
    const stage = canHunkStage;
    const key = `${file.path}:${hunkNumber}`;
    const busy = hunkBusy === key;
    const anyBusy = hunkBusy !== null;
    return (
      <button
        type="button"
        title={stage ? "Stage this hunk (partial staging)" : "Unstage this hunk"}
        disabled={anyBusy}
        onClick={(e) => {
          e.stopPropagation();
          onStageHunk(file.path, hunkNumber, stage);
        }}
        className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-[10.5px] disabled:opacity-40"
      >
        <Ms name={busy ? "progress_activity" : stage ? "add" : "remove"} className={`text-[12px] ${busy ? "animate-spin" : ""}`} />
        {stage ? "Stage Hunk" : "Unstage Hunk"}
      </button>
    );
  };

  /* --------------------------- top toolbar --------------------------- */
  const toolbar = (
    <div className="shrink-0 px-gutter-xl pt-gutter-md pb-gutter-sm flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Ms name={mode === "commit" ? "commit" : "difference"} className="text-[16px] text-brand shrink-0" />
          <h2 className="font-title text-title-md text-light-on-surface truncate">{title}</h2>
          {diff?.isRepo && (
            <>
              <span className="px-1.5 py-0.5 rounded bg-diff-add-bg text-diff-add-text font-mono text-[11px] tabular-nums shrink-0">+{diff.additions ?? 0}</span>
              <span className="px-1.5 py-0.5 rounded bg-diff-del-bg text-diff-del-text font-mono text-[11px] tabular-nums shrink-0">-{diff.deletions ?? 0}</span>
            </>
          )}
          {loading && <Ms name="progress_activity" className="text-[14px] text-brand animate-spin shrink-0" />}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-mono-sm text-light-on-surface-variant mr-1 hidden sm:inline">
            {files.length} file{files.length === 1 ? "" : "s"}
          </span>
          <div role="group" aria-label="Diff layout" className="inline-flex items-center p-0.5 rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
            <button
              type="button"
              title="Side-by-side diff"
              aria-pressed={viewMode === "split"}
              onClick={() => setDiffViewMode("split")}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-label text-[11px] transition-colors ${
                viewMode === "split" ? "bg-light-surface-container text-light-on-surface" : "text-light-on-surface-variant hover:text-light-on-surface"
              }`}
            >
              <Ms name="splitscreen_right" className="text-[13px]" /> Split
            </button>
            <button
              type="button"
              title="Inline diff"
              aria-pressed={viewMode === "inline"}
              onClick={() => setDiffViewMode("inline")}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-label text-[11px] transition-colors ${
                viewMode === "inline" ? "bg-light-surface-container text-light-on-surface" : "text-light-on-surface-variant hover:text-light-on-surface"
              }`}
            >
              <Ms name="view_agenda" className="text-[13px]" /> Inline
            </button>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh diff"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
          >
            <Ms name="refresh" className={`text-[14px] ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {file && mode !== "commit" && file.status !== "D" && (
            <button
              type="button"
              onClick={() => onEditFile(file.path)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm"
            >
              <Ms name="edit" className="text-[14px]" />
              Edit
            </button>
          )}
        </div>
      </div>
      {commit && mode === "commit" && (
        <div className="rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-body text-[12px] text-light-on-surface-variant">
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-light-surface-container text-light-on-surface">{commit.shortHash}</span>
            <span className="text-light-on-surface font-label text-label-sm">{commit.author}</span>
            {commit.email && <span className="font-mono text-[11px] text-light-on-surface-variant">&lt;{commit.email}&gt;</span>}
            <span>· {gitRelativeTime(commit.date)}</span>
            <span>· {commit.files.length} file{commit.files.length === 1 ? "" : "s"} changed</span>
          </div>
          {commit.body && <pre className="font-body text-[12.5px] leading-relaxed text-light-on-surface whitespace-pre-wrap m-0">{commit.body}</pre>}
        </div>
      )}
    </div>
  );

  const shell = (content: React.ReactNode) => (
    <section className="flex-1 flex flex-col min-h-0 overflow-hidden px-gutter-xl pb-gutter-lg gap-2">
      {toolbar}
      {content}
    </section>
  );

  if (!directory) {
    return shell(
      <div className="flex-1 rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center justify-center gap-2">
        <Ms name="folder_open" className="text-[26px] text-light-outline" />
        <p className="font-body text-body-sm text-light-on-surface-variant">No project selected. Pick a project to view its git diff.</p>
        <button type="button" onClick={() => useApp.getState().setView("projects")} className="px-gutter-md py-1.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg">
          Choose project
        </button>
      </div>,
    );
  }

  if (error) {
    return shell(
      <div className="flex-1 rounded-lg border border-light-outline-variant bg-light-error-container/30 p-8 text-center flex flex-col items-center justify-center gap-2">
        <Ms name="error" className="text-[26px] text-light-error" />
        <p className="font-body text-body-sm text-light-on-surface whitespace-pre-wrap max-w-lg">{error}</p>
        <button type="button" onClick={onRefresh} className="px-3 py-1 rounded-md border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low">
          Retry
        </button>
      </div>,
    );
  }

  if (loading && !diff) {
    return shell(
      <div className="flex-1 flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
        <Ms name="progress_activity" className="text-[18px] animate-spin" /> Loading diff…
      </div>,
    );
  }

  if (diff && !diff.isRepo) {
    return shell(
      <div className="flex-1 rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center justify-center gap-2">
        <Ms name="account_tree" className="text-[26px] text-light-outline" />
        <p className="font-body text-body-sm text-light-on-surface-variant">{shortPath(directory)} is not a git repository, so there is no diff to show.</p>
      </div>,
    );
  }

  if (!diff || files.length === 0 || !file) {
    const emptyMsg =
      mode === "staged"
        ? "No staged changes."
        : mode === "unstaged"
          ? "No unstaged changes."
          : mode === "commit"
            ? "This commit does not change any files."
            : "No uncommitted changes.";
    return shell(
      <div className="flex-1 rounded-lg border border-dashed border-light-outline-variant p-10 text-center flex flex-col items-center justify-center gap-2">
        <Ms name="check_circle" className="text-[26px] text-success" />
        <p className="font-body text-body-md text-light-on-surface">{emptyMsg}</p>
        <p className="font-body text-body-sm text-light-on-surface-variant">
          {mode === "working" ? `Working tree in ${shortPath(directory)} is clean.` : "Choose another view or change a file to see a diff here."}
        </p>
      </div>,
    );
  }

  const additions = file.additions;
  const deletions = file.deletions;
  const hasMoreLines = file.lines.length > visibleLines;

  return shell(
    <div className="flex-1 flex min-h-0 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden">
      {/* File list (file-level navigation) */}
      <aside aria-label="Changed files" className="hidden lg:flex flex-col w-[214px] shrink-0 border-r border-light-outline-variant overflow-y-auto bg-light-surface-container-low/50">
        <div className="px-2.5 py-1.5 border-b border-light-outline-variant flex items-center justify-between sticky top-0 bg-light-surface-container-low z-10">
          <span className="font-label text-[10.5px] uppercase tracking-wide text-light-on-surface-variant">Changed Files</span>
          <span className="font-mono text-[10.5px] text-light-on-surface-variant tabular-nums">{files.length}</span>
        </div>
        <div className="flex flex-col py-1">
          {files.map((f) => {
            const selected = f.path === file.path;
            const name = f.path.split("/").pop() || f.path;
            const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
            return (
              <button
                key={f.path}
                type="button"
                title={f.path}
                onClick={() => onFocusPath(f.path)}
                className={`flex items-start gap-1.5 px-2.5 py-1 text-left transition-colors ${selected ? "bg-light-surface-container" : "hover:bg-light-surface-container-low"}`}
              >
                <Ms name={fileIcon(name)} className={`text-[13px] shrink-0 mt-[2px] ${fileTextCls(name)}`} />
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="font-body text-[12px] leading-[15px] text-light-on-surface truncate">{name}</span>
                  {dir && <span className="font-mono text-[10px] text-light-on-surface-variant truncate">{dir}</span>}
                  <span className="font-mono text-[10px] text-light-on-surface-variant tabular-nums">
                    <span className="text-diff-add-text">+{f.additions}</span> <span className="text-diff-del-text">-{f.deletions}</span>
                  </span>
                </span>
                <span className={`font-mono text-[11px] font-medium shrink-0 mt-[1px] ${statusCls(f.status)}`} title={statusTitle(f.status)}>
                  {statusLabel(f.status)}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Diff pane */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* File navigation bar */}
        <div className="shrink-0 px-2.5 py-1.5 border-b border-light-outline-variant bg-light-surface-container-low flex items-center gap-1.5">
          <button
            type="button"
            title="Previous changed file"
            aria-label="Previous changed file"
            disabled={files.length < 2}
            onClick={() => pickFile(focusedIndex - 1)}
            className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container disabled:opacity-30"
          >
            <Ms name="chevron_left" className="text-[15px]" />
          </button>
          <select
            aria-label="Select changed file"
            value={file.path}
            onChange={(e) => onFocusPath(e.target.value)}
            className="relay-select flex-1 min-w-0 rounded border border-light-outline-variant bg-light-surface-container-lowest px-1.5 py-0.5 font-mono text-[11.5px] text-light-on-surface focus:outline-none focus:border-brand"
          >
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.status ? `${statusLabel(f.status)}  ` : ""}
                {f.path}
              </option>
            ))}
          </select>
          <span className="font-mono text-[10.5px] text-light-on-surface-variant tabular-nums shrink-0">
            {focusedIndex + 1} / {files.length}
          </span>
          <button
            type="button"
            title="Next changed file"
            aria-label="Next changed file"
            disabled={files.length < 2}
            onClick={() => pickFile(focusedIndex + 1)}
            className="inline-flex items-center justify-center w-6 h-6 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container disabled:opacity-30"
          >
            <Ms name="chevron_right" className="text-[15px]" />
          </button>
          <span className="w-px h-4 bg-light-outline-variant shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center gap-1 shrink-0">
            <span className="font-mono text-[11px] text-diff-add-text tabular-nums">+{additions}</span>
            <span className="font-mono text-[11px] text-diff-del-text tabular-nums">-{deletions}</span>
          </span>
          {file.status && (
            <span className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded font-label text-[10px] shrink-0 ${statusBadgeCls(file.status)}`} title={statusTitle(file.status)}>
              {file.untracked || file.status === "U" ? "Untracked" : file.status === "A" ? "Added" : file.status === "D" ? "Deleted" : file.status === "R" ? "Renamed" : "Modified"}
            </span>
          )}
          {(mode === "unstaged" || mode === "staged") && file.status !== "D" && file.status !== "U" && !file.untracked && (
            <button
              type="button"
              title={mode === "unstaged" ? "Stage file" : "Unstage file"}
              disabled={hunkBusy !== null}
              onClick={() => onStageFile(file.path, mode === "unstaged")}
              className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-[10.5px] disabled:opacity-40"
            >
              <Ms name={mode === "unstaged" ? "add" : "remove"} className="text-[12px]" />
              {mode === "unstaged" ? "Stage File" : "Unstage File"}
            </button>
          )}
          {(mode === "unstaged" || mode === "staged") && (file.status === "U" || file.untracked) && mode === "unstaged" && (
            <button
              type="button"
              title="Stage file"
              disabled={hunkBusy !== null}
              onClick={() => onStageFile(file.path, true)}
              className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-[10.5px] disabled:opacity-40"
            >
              <Ms name="add" className="text-[12px]" />
              Stage File
            </button>
          )}
        </div>

        {/* File path / rename header */}
        <div className="shrink-0 px-3 py-1 border-b border-light-outline-variant flex items-center gap-2 min-w-0 bg-light-surface-container-lowest/70">
          <Ms name={fileIcon(file.path.split("/").pop() || file.path)} className={`text-[13px] shrink-0 ${fileTextCls(file.path)}`} />
          {file.oldPath && file.oldPath !== file.path ? (
            <span className="font-mono text-[11.5px] text-light-on-surface-variant truncate min-w-0">
              <span className="line-through opacity-75">{file.oldPath}</span>
              <span className="mx-1.5">→</span>
              <span className="text-light-on-surface">{file.path}</span>
            </span>
          ) : (
            <span className="font-mono text-[11.5px] text-light-on-surface truncate min-w-0">{file.path}</span>
          )}
          {file.untracked && <span className="ml-auto font-label text-[10px] px-1.5 py-0.5 rounded bg-success-container text-on-success-container shrink-0">new file</span>}
        </div>

        {/* Diff content */}
        <div className="flex-1 overflow-auto min-h-0 bg-light-surface-container-lowest">
          {file.binary ? (
            <div className="px-4 py-6 text-center flex flex-col items-center gap-1.5">
              <Ms name="data_object" className="text-[22px] text-light-outline" />
              <p className="font-body text-body-sm text-light-on-surface-variant">Binary file — no text diff to display.</p>
            </div>
          ) : viewMode === "split" ? (
            <div className="font-mono text-[12px] leading-[20px]" data-diff-mode="split">
              {splitRows.map((row) => {
                if (row.kind === "hunk") {
                  return (
                    <div key={row.key} className="flex items-center justify-between gap-2 px-3 py-1 bg-light-surface-container text-light-outline text-[11px] border-y border-light-outline-variant/50">
                      <span className="whitespace-pre overflow-hidden text-ellipsis min-w-0">{row.text}</span>
                      {hunkAction(row.hunk)}
                    </div>
                  );
                }
                if (row.kind === "meta") {
                  return (
                    <div key={row.key} className="px-3 py-1.5 text-light-outline italic text-[11.5px]">
                      {row.text}
                    </div>
                  );
                }
                return (
                  <div key={row.key} className="grid grid-cols-2 min-w-0">
                    <SplitCell line={row.left} side="left" />
                    <SplitCell line={row.right} side="right" />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="font-mono text-[12px] leading-[20px]" data-diff-mode="inline">
              {shownLines.map((l, i) => {
                if (l.type === "hunk") {
                  return (
                    <div key={i} className="flex items-center justify-between gap-2 px-3 py-1 bg-light-surface-container text-light-outline text-[11px] border-y border-light-outline-variant/50">
                      <span className="whitespace-pre overflow-hidden text-ellipsis min-w-0">{l.text}</span>
                      {hunkAction(l.hunk)}
                    </div>
                  );
                }
                if (l.type === "meta") {
                  return (
                    <div key={i} className="px-3 py-1.5 text-light-outline italic text-[11.5px]">
                      {l.text}
                    </div>
                  );
                }
                return (
                  <div
                    key={i}
                    className={`flex min-w-max ${
                      l.type === "add"
                        ? "bg-diff-add-bg text-diff-add-text"
                        : l.type === "del"
                          ? "bg-diff-del-bg text-diff-del-text"
                          : "text-light-on-surface-variant"
                    }`}
                  >
                    <span className="w-10 text-right pr-2 shrink-0 select-none text-light-outline tabular-nums">{l.type === "add" ? "" : (l.oldNo ?? "")}</span>
                    <span className="w-10 text-right pr-2 shrink-0 select-none text-light-outline tabular-nums">{l.type === "del" ? "" : (l.newNo ?? "")}</span>
                    <span className="w-4 shrink-0 select-none font-semibold">{l.type === "add" ? "+" : l.type === "del" ? "-" : ""}</span>
                    <span className="whitespace-pre pr-4">{l.text}</span>
                  </div>
                );
              })}
            </div>
          )}

          {(hasMoreLines || file.truncated) && (
            <div className="sticky bottom-0 px-3 py-2 border-t border-light-outline-variant bg-light-surface-container-low/95 backdrop-blur-sm flex items-center justify-between gap-2">
              <span className="font-body text-[11.5px] text-light-on-surface-variant">
                {hasMoreLines
                  ? `Showing ${visibleLines.toLocaleString()} of ${file.lines.length.toLocaleString()} diff lines.`
                  : `Diff truncated to ${file.lines.length.toLocaleString()} lines for performance.`}
              </span>
              {hasMoreLines && (
                <button
                  type="button"
                  onClick={() => setVisibleLines((v) => v + LINE_STEP)}
                  className="px-2.5 py-1 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-[11px] text-light-on-surface hover:bg-light-surface-container"
                >
                  Show {Math.min(LINE_STEP, file.lines.length - visibleLines)} more lines
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
  );
}

function SplitCell({ line, side }: { line?: DiffLine; side: "left" | "right" }) {
  if (!line) {
    return (
      <div className={`flex min-h-[20px] min-w-0 border-light-outline-variant ${side === "left" ? "border-r" : ""} bg-light-surface-container-low/50`}>
        <span className="w-9 shrink-0" />
        <span className="w-4 shrink-0" />
        <span className="flex-1" />
      </div>
    );
  }
  const isAdd = line.type === "add";
  const isDel = line.type === "del";
  const bg = isAdd ? "bg-diff-add-bg text-diff-add-text" : isDel ? "bg-diff-del-bg text-diff-del-text" : "text-light-on-surface-variant";
  const showAdd = side === "right" && isAdd;
  const showDel = side === "left" && isDel;
  const lineNo = side === "left" ? line.oldNo : line.newNo;
  return (
    <div className={`flex min-h-[20px] min-w-0 ${side === "left" ? "border-r border-light-outline-variant" : ""} ${bg}`} data-diff-cell={isAdd ? "add" : isDel ? "del" : "ctx"}>
      <span className="w-9 text-right pr-2 shrink-0 select-none text-light-outline tabular-nums">{lineNo ?? ""}</span>
      <span className="w-4 shrink-0 select-none font-semibold">{showAdd ? "+" : showDel ? "-" : ""}</span>
      <span className="flex-1 min-w-0 whitespace-pre-wrap break-words pr-3" title={line.text}>
        {line.text}
      </span>
    </div>
  );
}
