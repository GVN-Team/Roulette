// Deploy command が「node deploy.mjs」のままでも動くようにするための中継ファイル。
// 中身は通常の「npx wrangler deploy」と同じ。
import { spawnSync } from "node:child_process";
console.log("[deploy.mjs] running: npx wrangler deploy");
const r = spawnSync("npx", ["wrangler", "deploy"], { stdio: "inherit", shell: process.platform === "win32" });
if (r.error) console.error("[deploy.mjs] failed to start:", r.error.message);
console.log("[deploy.mjs] exit code:", r.status);
process.exit(r.status ?? 1);
