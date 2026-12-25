import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  applyHunk,
  commitChanges,
  createBranch,
  deleteBranch,
  discardAllChanges,
  discardPaths,
  fetchRepo,
  generateCommitMessage,
  getBranches,
  getCommitDetails,
  getGitDiff,
  getGitState,
  getHistory,
  getIncomingOutgoing,
  getRemotes,
  getStashes,
  getTags,
  initRepository,
  isSafeRepoPath,
  parsePorcelainZ,
  parseUnifiedDiff,
  pullRepo,
  pushRepo,
  renameBranch,
  resolveConflict,
  stagePaths,
  stashApply,
  stashDrop,
  stashPush,
  switchBranch,
  syncRepo,
  unstagePaths,
} from "../electron/lib/git";
import { stopGitWatcher, watchGitRepository } from "../electron/lib/gitWatch";

const dirs: string[] = [];
const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Test User",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test User",
  GIT_COMMITTER_EMAIL: "test@example.com",
  LC_ALL: "C",
};

function rawGit(cwd: string, args: string[], allowFail = false) {
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: GIT_ENV, timeout: 30000 });
  if (res.status !== 0 && !allowFail) {
    throw new Error(`git ${args.join(" ")} failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res;
}

function tempDir(prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), `ma-git-${prefix}-`));
  dirs.push(dir);
  return dir;
}

function initRepo(name = "repo"): string {
  const dir = path.join(tempDir(name), "project");
  mkdirSync(dir, { recursive: true });
  rawGit(dir, ["init", "-b", "main"]);
  rawGit(dir, ["config", "user.name", "Test User"]);
  rawGit(dir, ["config", "user.email", "test@example.com"]);
  return dir;
}

function write(dir: string, rel: string, content: string) {
  const target = path.join(dir, rel);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
  return target;
}

function read(dir: string, rel: string) {
  return readFileSync(path.join(dir, rel), "utf8");
}

async function commitAll(dir: string, message: string) {
  const st = await getGitState(dir);
  if (st.staged.length + st.unstaged.length > 0) {
    const res = await commitChanges(dir, message, { stageAll: true });
    assert.equal(res.ok, true, res.error);
  }
}

test.after(() => {
  stopGitWatcher();
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

/* -------------------------------------------------------------------------- */
test("pure parsers & path validation", () => {
  assert.equal(isSafeRepoPath("src/app.tsx"), true);
  assert.equal(isSafeRepoPath("../escape.txt"), false);
  assert.equal(isSafeRepoPath("/etc/passwd"), false);
  assert.equal(isSafeRepoPath("a/../../b"), false);
  assert.equal(isSafeRepoPath(""), false);

  const parsed = parsePorcelainZ(" M a.txt\0R  new name.txt\0old name.txt\0?? dir/new.txt\0UU conflict.txt\0");
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[1], { x: "R", y: " ", path: "new name.txt", origPath: "old name.txt" });
  assert.equal(parsed[2].path, "dir/new.txt");

  const diff = parseUnifiedDiff(
    [
      "diff --git a/old.ts b/new.ts",
      "similarity index 80%",
      "rename from old.ts",
      "rename to new.ts",
      "--- a/old.ts",
      "+++ b/new.ts",
      "@@ -1,2 +1,2 @@",
      "-const a = 1;",
      "+const a = 2;",
      " export default a;",
    ].join("\n"),
  );
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, "R");
  assert.equal(diff[0].oldPath, "old.ts");
  assert.equal(diff[0].path, "new.ts");
  assert.equal(diff[0].additions, 1);
  assert.equal(diff[0].deletions, 1);
  assert.equal(diff[0].lines.find((l) => l.type === "hunk")?.hunk, 1);
});

/* -------------------------------------------------------------------------- */
test("repository detection and empty/unborn repository", async () => {
  const plain = tempDir("plain");
  const nonRepo = await getGitState(plain);
  assert.equal(nonRepo.isRepo, false);
  assert.equal(nonRepo.error, undefined);

  const missing = await getGitState(path.join(plain, "does-not-exist"));
  assert.equal(missing.isRepo, false);
  assert.match(missing.error ?? "", /does not exist/i);

  const dir = initRepo("unborn");
  const state = await getGitState(dir);
  assert.equal(state.isRepo, true);
  assert.equal(state.repoName, "project");
  assert.equal(state.branch, "main");
  assert.equal(state.hasHead, false);
  assert.equal(state.dirty, false);

  const diff = await getGitDiff(dir, { mode: "working" });
  assert.equal(diff.isRepo, true);
  assert.equal(diff.files.length, 0);

  const history = await getHistory(dir);
  assert.deepEqual(history.commits, []);
  assert.equal(history.hasMore, false);
});

test("initRepository turns a plain folder into a Git repository", async () => {
  const parent = tempDir("init");
  const dir = path.join(parent, "plain-folder");
  mkdirSync(dir, { recursive: true });
  write(dir, "notes.txt", "hello\n");

  let st = await getGitState(dir);
  assert.equal(st.isRepo, false);

  const res = await initRepository(dir);
  assert.equal(res.ok, true, res.error);
  assert.match(res.message ?? "", /Initialized/i);
  assert.equal(existsSync(path.join(dir, ".git")), true);

  st = await getGitState(dir);
  assert.equal(st.isRepo, true);
  assert.equal(st.branch, "main");
  assert.equal(st.hasHead, false);
  assert.deepEqual(st.unstaged.map((f) => `${f.status}:${f.path}`), ["U:notes.txt"]);

  // Initializing again is rejected without touching the existing repository.
  const again = await initRepository(dir);
  assert.equal(again.ok, false);
  assert.match(again.error ?? "", /already inside a Git repository/i);

  // A nested folder inside a repo is also rejected.
  const nested = path.join(dir, "nested");
  mkdirSync(nested, { recursive: true });
  const nestedRes = await initRepository(nested);
  assert.equal(nestedRes.ok, false);

  // Missing directory is reported cleanly.
  const missing = await initRepository(path.join(parent, "nope"));
  assert.equal(missing.ok, false);
  assert.match(missing.error ?? "", /does not exist/i);
});

test("modified, added, deleted, untracked and renamed files", async () => {
  const dir = initRepo("statuses");
  write(dir, "a.txt", "one\n");
  write(dir, "b.txt", "two\n");
  write(dir, "old.txt", "rename me\n");
  await commitAll(dir, "initial");

  write(dir, "a.txt", "one changed\n");
  unlinkSync(path.join(dir, "b.txt"));
  write(dir, "added.txt", "brand new\n");
  write(dir, "draft.txt", "untracked\n");
  rawGit(dir, ["mv", "old.txt", "renamed.txt"]);

  await stagePaths(dir, ["added.txt"]);
  const st = await getGitState(dir);
  assert.equal(st.isRepo, true);
  assert.equal(st.dirty, true);
  assert.deepEqual(
    st.staged.map((f) => `${f.status}:${f.path}`).sort(),
    ["A:added.txt", "R:renamed.txt"],
  );
  assert.deepEqual(
    st.unstaged.map((f) => `${f.status}:${f.path}`).sort(),
    ["D:b.txt", "M:a.txt", "U:draft.txt"],
  );
  assert.equal(st.additions > 0, true);
  assert.equal(st.deletions > 0, true);

  const stagedDiff = await getGitDiff(dir, { mode: "staged" });
  assert.deepEqual(stagedDiff.files.map((f) => f.path).sort(), ["added.txt", "renamed.txt"]);
  const renamed = stagedDiff.files.find((f) => f.path === "renamed.txt")!;
  assert.equal(renamed.status, "R");
  assert.equal(renamed.oldPath, "old.txt");

  const unstagedDiff = await getGitDiff(dir, { mode: "unstaged" });
  assert.deepEqual(unstagedDiff.files.map((f) => f.path).sort(), ["a.txt", "b.txt", "draft.txt"]);
  assert.equal(unstagedDiff.files.find((f) => f.path === "b.txt")?.status, "D");
  assert.equal(unstagedDiff.files.find((f) => f.path === "draft.txt")?.status, "U");

  const workingDiff = await getGitDiff(dir, { mode: "working" });
  assert.deepEqual(workingDiff.files.map((f) => f.path).sort(), ["a.txt", "added.txt", "b.txt", "draft.txt", "renamed.txt"]);

  const single = await getGitDiff(dir, { mode: "unstaged", path: "a.txt" });
  assert.deepEqual(single.files.map((f) => f.path), ["a.txt"]);
});

test("stage / unstage individual files and stage all", async () => {
  const dir = initRepo("staging");
  write(dir, "one.txt", "1\n");
  write(dir, "two.txt", "2\n");
  await commitAll(dir, "initial");

  write(dir, "one.txt", "1 changed\n");
  write(dir, "two.txt", "2 changed\n");
  const one = await stagePaths(dir, ["one.txt"]);
  assert.equal(one.ok, true);
  let st = await getGitState(dir);
  assert.deepEqual(st.staged.map((f) => f.path), ["one.txt"]);
  assert.deepEqual(st.unstaged.map((f) => f.path), ["two.txt"]);

  const un = await unstagePaths(dir, ["one.txt"]);
  assert.equal(un.ok, true);
  st = await getGitState(dir);
  assert.equal(st.staged.length, 0);
  assert.deepEqual(st.unstaged.map((f) => f.path).sort(), ["one.txt", "two.txt"]);

  const all = await stagePaths(dir, []);
  assert.equal(all.ok, true);
  st = await getGitState(dir);
  assert.deepEqual(st.staged.map((f) => f.path).sort(), ["one.txt", "two.txt"]);
  const unAll = await unstagePaths(dir, []);
  assert.equal(unAll.ok, true);
  st = await getGitState(dir);
  assert.equal(st.staged.length, 0);

  const bad = await stagePaths(dir, ["../outside.txt"]);
  assert.equal(bad.ok, false);
  assert.match(bad.error ?? "", /invalid path/i);
});

test("unstage works on an unborn branch", async () => {
  const dir = initRepo("unborn-stage");
  write(dir, "first.txt", "hello\n");
  const st1 = await stagePaths(dir, ["first.txt"]);
  assert.equal(st1.ok, true);
  assert.deepEqual((await getGitState(dir)).staged.map((f) => `${f.status}:${f.path}`), ["A:first.txt"]);
  const unstaged = await unstagePaths(dir, ["first.txt"]);
  assert.equal(unstaged.ok, true);
  const st = await getGitState(dir);
  assert.equal(st.staged.length, 0);
  assert.deepEqual(st.unstaged.map((f) => `${f.status}:${f.path}`), ["U:first.txt"]);
});

test("partial hunk staging and unstaging", async () => {
  const dir = initRepo("hunks");
  const original = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
  write(dir, "lines.txt", original);
  await commitAll(dir, "initial");

  const modified = modifiedLines();
  write(dir, "lines.txt", modified);

  let diff = await getGitDiff(dir, { mode: "unstaged", path: "lines.txt" });
  assert.equal(diff.files.length, 1);
  const hunks = diff.files[0].lines.filter((l) => l.type === "hunk");
  assert.equal(hunks.length, 2, "expected two separate hunks");

  // Stage the first hunk only.
  const s1 = await applyHunk(dir, "lines.txt", 1, "stage");
  assert.equal(s1.ok, true, s1.error);
  let st = await getGitState(dir);
  assert.deepEqual(st.staged.map((f) => f.path), ["lines.txt"]);
  assert.deepEqual(st.unstaged.map((f) => f.path), ["lines.txt"]);

  diff = await getGitDiff(dir, { mode: "staged", path: "lines.txt" });
  assert.equal(diff.files[0].lines.filter((l) => l.type === "hunk").length, 1, "only one hunk should be staged");
  diff = await getGitDiff(dir, { mode: "unstaged", path: "lines.txt" });
  assert.equal(diff.files[0].lines.filter((l) => l.type === "hunk").length, 1, "the other hunk remains unstaged");

  // Unstage that staged hunk again.
  const u1 = await applyHunk(dir, "lines.txt", 1, "unstage");
  assert.equal(u1.ok, true, u1.error);
  st = await getGitState(dir);
  assert.equal(st.staged.length, 0);
  diff = await getGitDiff(dir, { mode: "unstaged", path: "lines.txt" });
  assert.equal(diff.files[0].lines.filter((l) => l.type === "hunk").length, 2);

  // Stage the second hunk, then everything else.
  const s2 = await applyHunk(dir, "lines.txt", 2, "stage");
  assert.equal(s2.ok, true, s2.error);
  diff = await getGitDiff(dir, { mode: "staged", path: "lines.txt" });
  assert.equal(diff.files[0].lines.filter((l) => l.type === "hunk").length, 1);
  await stagePaths(dir, []);
  st = await getGitState(dir);
  assert.equal(st.staged.length, 1);
  assert.equal(st.unstaged.length, 0);

  const invalid = await applyHunk(dir, "lines.txt", 99, "stage");
  assert.equal(invalid.ok, false);
});

function modifiedLines() {
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  lines[0] = "line 1 CHANGED";
  lines[19] = "line 20 CHANGED";
  return lines.join("\n") + "\n";
}

test("commit validation, amend, stage-all commit and generated message", async () => {
  const dir = initRepo("commits");
  write(dir, "README.md", "hello\n");
  await commitAll(dir, "initial readme");

  write(dir, "README.md", "hello world\n");
  let res = await commitChanges(dir, "");
  assert.equal(res.ok, false);
  assert.match(res.error ?? "", /required/i);

  res = await commitChanges(dir, "Must not commit unstaged");
  assert.equal(res.ok, false);
  assert.match(res.error ?? "", /No staged changes/i);

  const genEmpty = await generateCommitMessage(dir, "staged");
  assert.equal(genEmpty.ok, false);
  assert.match(genEmpty.error ?? "", /Stage changes/i);

  await stagePaths(dir, ["README.md"]);
  const gen = await generateCommitMessage(dir, "staged");
  assert.equal(gen.ok, true);
  assert.match(gen.message ?? "", /^Update README\.md/);
  assert.match(gen.message ?? "", /\+1 -1/);

  res = await commitChanges(dir, "Update README");
  assert.equal(res.ok, true, res.error);
  let st = await getGitState(dir);
  assert.equal(st.dirty, false);

  // stageAll option stages everything before committing
  write(dir, "new-file.ts", "export const x = 1;\n");
  res = await commitChanges(dir, "Add new file", { stageAll: true });
  assert.equal(res.ok, true, res.error);

  // amend
  write(dir, "new-file.ts", "export const x = 2;\n");
  await stagePaths(dir, ["new-file.ts"]);
  res = await commitChanges(dir, "Add new file (amended)", { amend: true });
  assert.equal(res.ok, true, res.error);

  const hist = await getHistory(dir, { limit: 10 });
  assert.equal(hist.commits.length, 3);
  assert.equal(hist.commits[0].subject, "Add new file (amended)");
  assert.deepEqual(hist.commits.map((c) => c.subject), ["Add new file (amended)", "Update README", "initial readme"]);
});

test("commit history pagination and commit details", async () => {
  const dir = initRepo("history");
  write(dir, "notes.txt", "base\n");
  await commitAll(dir, "commit 1");
  for (let i = 2; i <= 25; i++) {
    write(dir, "notes.txt", `base ${i}\n`);
    await commitAll(dir, `commit ${i}`);
  }

  const page1 = await getHistory(dir, { limit: 10, skip: 0 });
  assert.equal(page1.commits.length, 10);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.commits[0].subject, "commit 25");
  assert.equal(page1.commits[9].subject, "commit 16");

  const page2 = await getHistory(dir, { limit: 10, skip: 10 });
  assert.equal(page2.commits.length, 10);
  assert.equal(page2.commits[0].subject, "commit 15");
  assert.equal(page2.hasMore, true);

  const page3 = await getHistory(dir, { limit: 10, skip: 20 });
  assert.equal(page3.commits.length, 5);
  assert.equal(page3.hasMore, false);
  assert.equal(page3.commits[4].subject, "commit 1");

  const first = page3.commits[4];
  const details = await getCommitDetails(dir, first.hash);
  assert.ok(details);
  assert.equal(details!.subject, "commit 1");
  assert.equal(details!.author, "Test User");
  assert.equal(details!.email, "test@example.com");
  assert.equal(details!.files.length, 1);
  assert.equal(details!.files[0].path, "notes.txt");
  assert.equal(details!.files[0].status, "A");
  assert.equal(details!.diff.files[0].path, "notes.txt");
  assert.equal(details!.diff.files[0].additions, 1);

  const latest = await getCommitDetails(dir, page1.commits[0].hash);
  assert.equal(latest!.files[0].additions, 1);
  assert.equal(latest!.files[0].deletions, 1);

  assert.equal(await getCommitDetails(dir, "not-a-hash"), null);
  assert.equal(await getCommitDetails(dir, "../HEAD"), null);
});

test("branches: create, switch, rename, delete, detached HEAD", async () => {
  const dir = initRepo("branches");
  write(dir, "app.txt", "v1\n");
  await commitAll(dir, "init");

  let res = await createBranch(dir, "feature/agent-ui");
  assert.equal(res.ok, true, res.error);
  let st = await getGitState(dir);
  assert.equal(st.branch, "feature/agent-ui");

  res = await createBranch(dir, "bad name");
  assert.equal(res.ok, false);
  res = await createBranch(dir, "-leading-dash");
  assert.equal(res.ok, false);
  res = await createBranch(dir, "feature/agent-ui");
  assert.equal(res.ok, false);
  assert.match(res.error ?? "", /already exists/i);

  res = await switchBranch(dir, "main");
  assert.equal(res.ok, true, res.error);
  st = await getGitState(dir);
  assert.equal(st.branch, "main");

  res = await renameBranch(dir, "main", "trunk");
  assert.equal(res.ok, true, res.error);
  assert.equal((await getGitState(dir)).branch, "trunk");

  // delete merged branch (feature has no extra commits)
  res = await deleteBranch(dir, "feature/agent-ui");
  assert.equal(res.ok, true, res.error);
  assert.equal((await getBranches(dir)).local.some((b) => b.name === "feature/agent-ui"), false);

  // unmerged branch needs force
  await createBranch(dir, "feature/wip");
  write(dir, "wip.txt", "wip\n");
  await commitAll(dir, "wip commit");
  await switchBranch(dir, "trunk");
  res = await deleteBranch(dir, "feature/wip", false);
  assert.equal(res.ok, false);
  assert.match(res.error ?? "", /not fully merged/i);
  res = await deleteBranch(dir, "feature/wip", true);
  assert.equal(res.ok, true, res.error);

  const selfDelete = await deleteBranch(dir, "trunk");
  assert.equal(selfDelete.ok, false);

  const branches = await getBranches(dir);
  assert.equal(branches.current, "trunk");
  assert.equal(branches.local.find((b) => b.current)?.name, "trunk");
  assert.equal(branches.detached, false);

  rawGit(dir, ["checkout", "--detach", "HEAD"]);
  st = await getGitState(dir);
  assert.equal(st.detached, true);
  const detachedBranches = await getBranches(dir);
  assert.equal(detachedBranches.detached, true);
  const commitDetached = await commitChanges(dir, "nope");
  assert.equal(commitDetached.ok, false);
  const pushDetached = await pushRepo(dir);
  assert.equal(pushDetached.ok, false);
});

/* -------------------------------------------------------------------------- */
test("fetch, push, pull, sync, incoming/outgoing and remote errors", async () => {
  const base = tempDir("remote");
  const bare = path.join(base, "remote.git");
  mkdirSync(bare);
  rawGit(bare, ["init", "--bare"]);
  rawGit(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);

  const repo = path.join(base, "work1");
  mkdirSync(repo);
  rawGit(repo, ["init", "-b", "main"]);
  rawGit(repo, ["config", "user.name", "Test User"]);
  rawGit(repo, ["config", "user.email", "test@example.com"]);
  write(repo, "file.txt", "v1\n");
  await commitAll(repo, "v1");

  // No remote configured yet.
  assert.equal((await pushRepo(repo)).ok, false);
  assert.match((await pushRepo(repo)).error ?? "", /No remotes/i);
  assert.equal((await fetchRepo(repo)).ok, false);
  assert.equal((await pullRepo(repo)).ok, false);
  assert.equal((await syncRepo(repo)).ok, false);

  rawGit(repo, ["remote", "add", "origin", bare]);
  const remotes = await getRemotes(repo);
  assert.equal(remotes.length, 1);
  assert.equal(remotes[0].name, "origin");
  assert.equal(remotes[0].url, bare);

  // Pull without upstream should explain what is missing.
  const noUpstream = await pullRepo(repo);
  assert.equal(noUpstream.ok, false);
  assert.match(noUpstream.error ?? "", /upstream/i);

  // First push publishes the branch and sets upstream.
  const pushed = await pushRepo(repo);
  assert.equal(pushed.ok, true, pushed.error);
  let st = await getGitState(repo);
  assert.equal(st.upstream, "origin/main");
  assert.equal(st.ahead, 0);

  // Clone a second working copy and push a commit from it.
  const clone = path.join(base, "work2");
  rawGit(base, ["clone", bare, clone]);
  rawGit(clone, ["config", "user.name", "Test User"]);
  rawGit(clone, ["config", "user.email", "test@example.com"]);
  write(clone, "file.txt", "v2 from clone\n");
  await commitAll(clone, "v2 from clone");
  const clonePush = await pushRepo(clone);
  assert.equal(clonePush.ok, true, clonePush.error);

  // Publish a remote-only branch and check it out in the first repo via a tracking branch.
  rawGit(clone, ["branch", "feature/remote-only"]);
  rawGit(clone, ["push", "origin", "feature/remote-only"]);

  // Repo sees an incoming commit after fetch.
  const fetched = await fetchRepo(repo);
  assert.equal(fetched.ok, true, fetched.error);
  let branchState = await getBranches(repo);
  assert.equal(branchState.remote.some((b) => b.name === "origin/feature/remote-only"), true);
  const tracked = await switchBranch(repo, "origin/feature/remote-only");
  assert.equal(tracked.ok, true, tracked.error);
  st = await getGitState(repo);
  assert.equal(st.branch, "feature/remote-only");
  assert.equal(st.upstream, "origin/feature/remote-only");
  const back = await switchBranch(repo, "main");
  assert.equal(back.ok, true, back.error);
  st = await getGitState(repo);
  assert.equal(st.behind, 1);
  assert.equal(st.ahead, 0);
  let io = await getIncomingOutgoing(repo);
  assert.equal(io.upstream, "origin/main");
  assert.equal(io.incoming.length, 1);
  assert.equal(io.incoming[0].subject, "v2 from clone");
  assert.equal(io.outgoing.length, 0);

  // Pull fast-forwards.
  const pulled = await pullRepo(repo);
  assert.equal(pulled.ok, true, pulled.error);
  assert.equal(read(repo, "file.txt"), "v2 from clone\n");
  st = await getGitState(repo);
  assert.equal(st.behind, 0);

  // Local commit becomes outgoing, push clears it.
  write(repo, "local.txt", "from main\n");
  await commitAll(repo, "local commit");
  io = await getIncomingOutgoing(repo);
  assert.equal(io.outgoing.length, 1);
  assert.equal(io.outgoing[0].subject, "local commit");
  const pushed2 = await pushRepo(repo);
  assert.equal(pushed2.ok, true, pushed2.error);
  assert.equal((await getIncomingOutgoing(repo)).outgoing.length, 0);

  // Sync pulls a remote change from the clone (bring the clone up to date first).
  rawGit(clone, ["pull", "--no-edit"]);
  write(clone, "file.txt", "v3 from clone\n");
  await commitAll(clone, "v3 from clone");
  rawGit(clone, ["push"]);
  const synced = await syncRepo(repo);
  assert.equal(synced.ok, true, synced.error);
  assert.equal(read(repo, "file.txt"), "v3 from clone\n");
  assert.equal((await getIncomingOutgoing(repo)).incoming.length, 0);

  // Broken remote path → friendly network/remote error, not a crash.
  rawGit(repo, ["remote", "set-url", "origin", path.join(base, "missing.git")]);
  const badFetch = await fetchRepo(repo);
  assert.equal(badFetch.ok, false);
  assert.match(badFetch.error ?? "", /network|remote|repository|does not appear/i);

  // Authentication failure (401 from a local HTTP server) → friendly auth error.
  const server = createServer((_req, res) => {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="test"' });
    res.end("Unauthorized");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  const authRepo = initRepo("auth");
  write(authRepo, "a.txt", "a\n");
  await commitAll(authRepo, "init");
  rawGit(authRepo, ["remote", "add", "origin", `http://127.0.0.1:${port}/private.git`]);
  const authFetch = await fetchRepo(authRepo);
  server.close();
  assert.equal(authFetch.ok, false);
  assert.match(authFetch.error ?? "", /authentication|credentials|remote|access/i);
});

/* -------------------------------------------------------------------------- */
async function makeConflictRepo(name: string) {
  const dir = initRepo(name);
  write(dir, "shared.txt", "base\n");
  await commitAll(dir, "base");
  await createBranch(dir, "feature");
  write(dir, "shared.txt", "feature version\n");
  await commitAll(dir, "feature change");
  await switchBranch(dir, "main");
  write(dir, "shared.txt", "main version\n");
  await commitAll(dir, "main change");
  const merge = rawGit(dir, ["merge", "feature"], true);
  assert.notEqual(merge.status, 0, "merge should conflict");
  return dir;
}

test("merge conflicts are detected and resolved with ours / theirs / mark", async () => {
  const dir = await makeConflictRepo("conflict-ours");
  let st = await getGitState(dir);
  assert.equal(st.operation, "merge");
  assert.deepEqual(st.conflicts.map((f) => f.path), ["shared.txt"]);
  assert.equal(st.staged.length, 0);
  const blocked = await discardAllChanges(dir);
  assert.equal(blocked.ok, false);
  const blockedCommit = await commitChanges(dir, "should not commit");
  assert.equal(blockedCommit.ok, false);

  const res = await resolveConflict(dir, "shared.txt", "ours");
  assert.equal(res.ok, true, res.error);
  assert.equal(read(dir, "shared.txt"), "main version\n");
  st = await getGitState(dir);
  assert.equal(st.conflicts.length, 0);
  const done = await commitChanges(dir, "Merge feature");
  assert.equal(done.ok, true, done.error);
  assert.equal((await getGitState(dir)).operation, null);
  const mergeCommit = (await getHistory(dir, { limit: 1 })).commits[0];
  const mergeDetails = await getCommitDetails(dir, mergeCommit.hash);
  assert.ok(mergeDetails);
  assert.equal(mergeDetails!.subject, "Merge feature");
  // Resolved with "ours": the merge result matches the first parent, so there is no diff vs. main.
  assert.deepEqual(mergeDetails!.files.map((f) => f.path), []);

  const dir2 = await makeConflictRepo("conflict-theirs");
  const res2 = await resolveConflict(dir2, "shared.txt", "theirs");
  assert.equal(res2.ok, true, res2.error);
  assert.equal(read(dir2, "shared.txt"), "feature version\n");
  const mergedTheirs = await commitChanges(dir2, "Merge feature (theirs)");
  assert.equal(mergedTheirs.ok, true, mergedTheirs.error);
  const theirsCommit = (await getHistory(dir2, { limit: 1 })).commits[0];
  const theirsDetails = await getCommitDetails(dir2, theirsCommit.hash);
  assert.ok(theirsDetails);
  assert.deepEqual(theirsDetails!.files.map((f) => `${f.status}:${f.path}`), ["M:shared.txt"]);
  assert.equal(theirsDetails!.diff.files.length, 1);
  assert.equal(theirsDetails!.diff.files[0].additions, 1);

  const dir3 = await makeConflictRepo("conflict-mark");
  const res3 = await resolveConflict(dir3, "shared.txt", "mark");
  assert.equal(res3.ok, true, res3.error);
  const st3 = await getGitState(dir3);
  assert.equal(st3.conflicts.length, 0);
  assert.equal(st3.staged.some((f) => f.path === "shared.txt"), true);

  const notConflicted = await resolveConflict(dir, "shared.txt", "ours");
  assert.equal(notConflicted.ok, false);
});

/* -------------------------------------------------------------------------- */
test("discard individual and all changes", async () => {
  const dir = initRepo("discard");
  write(dir, "tracked.txt", "original\n");
  await commitAll(dir, "init");

  write(dir, "tracked.txt", "changed\n");
  write(dir, "untracked.txt", "temp\n");
  let res = await discardPaths(dir, [{ path: "tracked.txt" }]);
  assert.equal(res.ok, true, res.error);
  assert.equal(read(dir, "tracked.txt"), "original\n");
  assert.equal(existsSync(path.join(dir, "untracked.txt")), true);

  res = await discardPaths(dir, [{ path: "untracked.txt", untracked: true }]);
  assert.equal(res.ok, true, res.error);
  assert.equal(existsSync(path.join(dir, "untracked.txt")), false);

  // discard unstaged layer only: staged snapshot must be preserved
  write(dir, "tracked.txt", "staged version\n");
  await stagePaths(dir, ["tracked.txt"]);
  write(dir, "tracked.txt", "unstaged layer\n");
  res = await discardPaths(dir, [{ path: "tracked.txt" }]);
  assert.equal(res.ok, true, res.error);
  assert.equal(read(dir, "tracked.txt"), "staged version\n", "working tree should revert to the staged snapshot");
  let stagedState = await getGitState(dir);
  assert.deepEqual(stagedState.staged.map((f) => `${f.path}:${f.status}`), ["tracked.txt:M"]);
  assert.equal(stagedState.unstaged.length, 0);

  // discard all: staged modify + staged new file + unstaged modify + untracked
  write(dir, "new-staged.txt", "new staged\n");
  await stagePaths(dir, ["new-staged.txt"]);
  write(dir, "extra.txt", "untracked\n");
  write(dir, "tracked.txt", "unstaged layer\n");

  res = await discardAllChanges(dir, true);
  assert.equal(res.ok, true, res.error);
  const st = await getGitState(dir);
  assert.equal(st.dirty, false);
  assert.equal(read(dir, "tracked.txt"), "original\n");
  assert.equal(existsSync(path.join(dir, "new-staged.txt")), false);
  assert.equal(existsSync(path.join(dir, "extra.txt")), false);

  // Discard all on a clean tree is a no-op success.
  res = await discardAllChanges(dir, true);
  assert.equal(res.ok, true);
});

test("stashes: push, list, apply, pop, drop", async () => {
  const dir = initRepo("stash");
  write(dir, "app.txt", "base\n");
  await commitAll(dir, "base");

  assert.equal((await stashPush(dir, "empty")).ok, false);

  write(dir, "app.txt", "changed\n");
  write(dir, "scratch.txt", "untracked\n");
  const pushed = await stashPush(dir, "work in progress", true);
  assert.equal(pushed.ok, true, pushed.error);
  assert.equal((await getGitState(dir)).dirty, false);
  assert.equal(existsSync(path.join(dir, "scratch.txt")), false);

  let stashes = await getStashes(dir);
  assert.equal(stashes.length, 1);
  assert.match(stashes[0].message, /work in progress/);
  assert.equal(stashes[0].ref, "stash@{0}");

  const applied = await stashApply(dir, stashes[0].ref, false);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(read(dir, "app.txt"), "changed\n");
  assert.equal(existsSync(path.join(dir, "scratch.txt")), true);
  assert.equal((await getStashes(dir)).length, 1, "apply keeps the stash entry");

  // restore a clean tree, then pop removes the entry
  assert.equal((await discardAllChanges(dir, true)).ok, true);
  const popped = await stashApply(dir, "stash@{0}", true);
  assert.equal(popped.ok, true, popped.error);
  assert.equal((await getStashes(dir)).length, 0);
  assert.equal(read(dir, "app.txt"), "changed\n");

  // push + drop
  const pushed2 = await stashPush(dir, "to drop", true);
  assert.equal(pushed2.ok, true, pushed2.error);
  const dropped = await stashDrop(dir, "stash@{0}");
  assert.equal(dropped.ok, true, dropped.error);
  assert.equal((await getStashes(dir)).length, 0);

  // invalid stash ref rejected
  const bad = await stashDrop(dir, "stash@{0}; rm -rf /");
  assert.equal(bad.ok, false);
});

test("tags and remotes listing", async () => {
  const dir = initRepo("tags");
  write(dir, "a.txt", "a\n");
  await commitAll(dir, "first");
  rawGit(dir, ["tag", "v1.0.0"]);
  rawGit(dir, ["tag", "-a", "v2.0.0", "-m", "second release"]);
  const tags = await getTags(dir);
  assert.deepEqual(tags.map((t) => t.name).sort(), ["v1.0.0", "v2.0.0"]);
  const annotated = tags.find((t) => t.name === "v2.0.0")!;
  assert.match(annotated.subject ?? "", /second release/);

  rawGit(dir, ["remote", "add", "origin", "https://example.com/acme/demo.git"]);
  rawGit(dir, ["remote", "add", "upstream", "https://example.com/acme/upstream.git"]);
  const remotes = await getRemotes(dir);
  assert.deepEqual(remotes.map((r) => r.name).sort(), ["origin", "upstream"]);
});

/* -------------------------------------------------------------------------- */
test("multiple repositories stay isolated when switching context", async () => {
  const repoA = initRepo("switch-a");
  write(repoA, "a.txt", "a\n");
  await commitAll(repoA, "a1");
  await createBranch(repoA, "only-in-a");

  const repoB = initRepo("switch-b");
  write(repoB, "b.txt", "b\n");
  await commitAll(repoB, "b1");
  write(repoB, "b.txt", "b changed\n");

  // Switch back and forth — state must be independent.
  const a1 = await getGitState(repoA);
  const b1 = await getGitState(repoB);
  const a2 = await getGitState(repoA);
  assert.equal(a1.branch, "only-in-a");
  assert.equal(b1.branch, "main");
  assert.equal(b1.unstaged[0].path, "b.txt");
  assert.equal(a2.branch, "only-in-a");
  assert.equal(a2.dirty, false);
  assert.equal(a1.repoRoot, realpathSync(repoA));
  assert.equal(b1.repoRoot, realpathSync(repoB));
  assert.equal((await getGitDiff(repoA, { mode: "working" })).files.length, 0);
  assert.equal((await getGitDiff(repoB, { mode: "working" })).files[0].path, "b.txt");
});

test("filesystem watcher reports repository changes and stops cleanly", async () => {
  const dir = initRepo("watch");
  write(dir, "watch.txt", "v1\n");
  await commitAll(dir, "init");

  const events: string[] = [];
  const res = watchGitRepository(dir, (changed) => events.push(changed));
  assert.equal(res.dir, path.resolve(dir));

  write(dir, "watch.txt", "v2\n");
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(events.length > 0, true, "watcher should report work-tree changes");
  assert.equal(events[events.length - 1], path.resolve(dir));

  stopGitWatcher();
  const before = events.length;
  write(dir, "watch.txt", "v3\n");
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(events.length, before, "no events after the watcher is stopped");
});
