import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (!existsSync("dist-electron/main.cjs")) {
  console.error("dist-electron/main.cjs is missing — run `node scripts/build-electron.mjs` first.");
  process.exit(1);
}

const electronBin = (await import("electron")).default;
const child = spawn(electronBin, ["."], {
  stdio: "inherit",
  env: { ...process.env, ELECTRON_DEV_URL: process.env.ELECTRON_DEV_URL || "" },
});

child.on("exit", (code) => process.exit(code ?? 0));
