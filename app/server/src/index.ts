import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { existsSync, readFileSync } from "node:fs";
import { resolveConfigRoot } from "./core/config-root";
import { buildSettingsSources } from "./core/settings-sources";
import { listEffectivelyEnabledPlugins } from "./core/installed-plugins";
import { listSkills } from "./core/skills";
import type { SkillOverrideState } from "./core/skills";
import {
  computeSkillOverrideDiff,
  applySkillOverrideDiff,
  settingsPathForScope,
  type SkillOverrideScope,
} from "./core/skill-overrides";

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

  // R1u-b — content peek only (design-guidelines.md's "Content peek" panel section, NOT the
  // full editor route — that stays W-series). `:id` is the skill's surface.path, matching how
  // the client already keys rows (see skills-api.ts) — there is no separate skill-id concept
  // yet. Deliberately re-runs listSkills() and matches against ITS OWN discovered surfaces
  // rather than reading `id` as a raw filesystem path: an arbitrary client-supplied path must
  // never be handed to readFileSync directly, or this becomes a path-traversal read of
  // anything on disk. Read-only; this route has no write counterpart.
  app.get("/api/skills/:id/content", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    });
    const match = skills.find((s) => s.surface.path === id);
    if (!match) return c.json({ error: "not found" }, 404);

    try {
      const content = readFileSync(match.surface.realPath, "utf8");
      return c.json({ content });
    } catch {
      return c.json({ error: "could not read file" }, 500);
    }
  });

  // ---- W2: skillOverrides mutation, routed entirely through W1's dry-run/apply engine ----
  //
  // Two-step, per R5 ("every mutation is dry-run first; the diff is the product, apply is a
  // second explicit act"): POST .../diff computes and returns a Diff WITHOUT touching disk;
  // POST .../apply takes that same Diff back and applies it. The server never mutates on the
  // strength of the /diff call alone — the client must round-trip the Diff it was handed.
  //
  // Both routes re-run listSkills() and match `:id` against ITS OWN discovered surfaces (same
  // discipline as the content-peek route above) rather than trusting a client-supplied skill
  // name/path — an arbitrary name must never reach the settings writer unchecked, and a plugin
  // skill must be rejected here even if a client tried to bypass the UI's own disabled control.
  interface SkillOverrideRequestBody {
    scope?: string;
    state?: string;
    remove?: boolean;
  }

  function resolveSkillOrError(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | { invocationName: string } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = skills.find((s) => s.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginSkill) {
      // R1's plugin-skill guard, enforced server-side too — not just a disabled button client-
      // side. skillOverrides does not reach plugin skills (skills.md §9.1); this must be a hard
      // 400, never a write attempt.
      return { error: { message: "skillOverrides does not reach plugin skills", status: 400 } };
    }
    return { invocationName: match.invocationName };
  }

  function parseScope(raw: string | undefined): SkillOverrideScope | undefined {
    if (raw === "user" || raw === "project" || raw === "local") return raw;
    return undefined;
  }

  function parseState(raw: string | undefined): SkillOverrideState | undefined {
    if (raw === "on" || raw === "name-only" || raw === "user-invocable-only" || raw === "off") return raw;
    return undefined;
  }

  app.post("/api/skills/:id/skill-override/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as SkillOverrideRequestBody;
    const scope = parseScope(body.scope) ?? "user";
    const remove = body.remove === true;
    const state = parseState(body.state);
    if (!remove && !state) {
      return c.json({ error: "state must be one of on|name-only|user-invocable-only|off, or remove:true" }, 400);
    }

    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }

    const diff = computeSkillOverrideDiff({
      target: { scope, scopeDir: scopeDir! },
      skillName: resolved.invocationName,
      state: state ?? "on",
      remove,
    });
    return c.json({ diff });
  });

  app.post("/api/skills/:id/skill-override/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: unknown };
    const diff = body.diff as { summary: string; files: { path: string; before: string | undefined; after: string | undefined }[] } | undefined;
    if (!diff || !Array.isArray(diff.files)) {
      return c.json({ error: "missing diff in request body — apply requires the exact Diff returned by /diff" }, 400);
    }

    // Defense in depth: only ever apply a diff whose file paths are ones this scope's
    // settings-writer would itself produce for this skill — never let an arbitrary path
    // supplied by the client reach applyDiff. Recompute the CURRENT diff paths server-side and
    // require the client's diff to target the same path set (the client is expected to have
    // gotten `diff` FROM the /diff route above, unmodified).
    const scope = parseScope((c.req.query("scope") || undefined)) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    const pathsMatch = diff.files.every((f) => f.path === expectedPath);
    if (!pathsMatch) {
      return c.json({ error: "diff targets an unexpected path for this scope" }, 400);
    }

    const result = applySkillOverrideDiff(diff);
    return c.json({ result });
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
