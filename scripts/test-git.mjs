import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const outDir = mkdtempSync(path.join(tmpdir(), "multiagent-git-tests-"));
const outFile = path.join(outDir, "git.test.mjs");

try {
  await build({
    entryPoints: ["tests/git.test.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    outfile: outFile,
    logLevel: "warning",
  });
  const extra = process.argv.slice(2);
  const res = spawnSync(process.execPath, ["--test", ...(extra.length ? extra : []), outFile], { stdio: "inherit", env: { ...process.env } });
  process.exitCode = res.status ?? 1;
} finally {
  try {
    rmSync(outDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
