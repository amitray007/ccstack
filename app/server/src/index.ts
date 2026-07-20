import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { existsSync } from "node:fs";
import { resolveConfigRoot } from "./core/config-root";

export interface ServerOptions {
  port: number;
  claudeDirOverride?: string;
  /** Serve built web assets from dist-web/. Off in dev, where Vite serves the web app. */
  serveWebAssets?: boolean;
}

/**
 * Build the Hono app. Single process, localhost-only (bound explicitly by the caller in
 * cli/src/index.ts — this module never binds a socket itself, so it stays testable).
 */
export function createApp(opts: ServerOptions) {
  const configRoot = resolveConfigRoot({ cliFlag: opts.claudeDirOverride });

  const app = new Hono();

  app.get("/api/config-root", (c) => {
    return c.json({ path: configRoot.path, source: configRoot.source });
  });

  const serveWeb = opts.serveWebAssets ?? existsSync("./dist-web/index.html");
  if (serveWeb) {
    // Serve the built web app. In dev, Vite's own server handles the web app (see dev.ts);
    // in production the built assets live in dist-web/ next to this file.
    app.use("/*", serveStatic({ root: "./dist-web" }));
    app.get("/*", serveStatic({ path: "./dist-web/index.html" }));
  }

  return app;
}
