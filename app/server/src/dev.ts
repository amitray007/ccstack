/**
 * `bun dev` — local development entry point. Runs Vite's dev server (HMR for app/web) and
 * proxies API requests from it to a Hono instance on a second port, both spawned from this
 * one `bun dev` invocation so the developer only runs one command. Production (`bun build`
 * + the compiled CLI) instead serves pre-built static assets directly from Hono — see
 * app/server/src/index.ts and cli/src/index.ts.
 */
import { createApp } from "./index";

const API_PORT = 4317;
const app = createApp({ port: API_PORT, serveWebAssets: false });

Bun.serve({
  fetch: app.fetch,
  port: API_PORT,
  hostname: "127.0.0.1",
  // Native folder selection is intentionally human-paced; Bun's 10s default can abort the
  // request while Finder is still open. Bun caps this value at 255 seconds.
  idleTimeout: 255,
});

console.log(`API on http://localhost:${API_PORT}`);

const vite = Bun.spawn(
  ["bun", "x", "vite", "--config", "app/web/vite.config.ts", "--port", "5273", "--strictPort"],
  { stdout: "inherit", stderr: "inherit", stdin: "inherit" },
);

process.on("exit", () => vite.kill());
process.on("SIGINT", () => {
  vite.kill();
  process.exit(0);
});

await vite.exited;
