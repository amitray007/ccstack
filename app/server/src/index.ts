import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { existsSync } from "node:fs";
import { resolveConfigRoot } from "./core/config-root";
import { buildSettingsSources } from "./core/settings-sources";
import { listEffectivelyEnabledPlugins } from "./core/installed-plugins";
import { listSkills } from "./core/skills";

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

  // R1u — Skills read model. `?projectDir=` is an explicit query param rather than a
  // server-side cwd guess: F1-F5 did not wire project-scope resolution into the HTTP layer
  // (D2's scope sequence is a client-side/CLI-argument concern in the current build), so
  // this stays a plain optional parameter until a scope-selector unit threads it properly.
  app.get("/api/skills", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    });
    return c.json({ skills });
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
