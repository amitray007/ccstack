import { Hono } from "hono";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { resolveConfigRoot } from "./core/config-root";
import { buildSettingsSources } from "./core/settings-sources";
import {
  listEffectivelyEnabledPlugins,
  readInstalledPluginsFile,
  type InstalledPluginRecord,
} from "./core/installed-plugins";
import {
  listPlugins,
  pluginDisableClosure,
  pluginEnableClosure,
  type PluginComponentSummary,
} from "./core/plugins";
import { listPluginComponents } from "./core/plugin-components";
import {
  applyPluginOwnedCopy,
  listPluginOwnedCopies,
  planPluginOwnedCopy,
  type PluginOwnedCopyAction,
  type PluginOwnedCopyScope,
} from "./core/plugin-owned-copies";
import { listSkills } from "./core/skills";
import type { SkillListItem, SkillOverrideState } from "./core/skills";
import { listCommands } from "./core/commands";
import type { CommandListItem } from "./core/commands";
import {
  applyCreateCommandDiff,
  commandExists,
  computeCreateCommandDiff,
  validateCommandName,
} from "./core/command-crud";
import { listAgents, type AgentListItem } from "./core/agents";
import {
  agentFileExists,
  applyAgentDiff,
  computeCreateAgentDiff,
  computeDeleteAgentDiff,
  computeRenameAgentDiff,
  isPathInsideAgentsDir,
  validateAgentContent,
  validateAgentName,
} from "./core/agent-crud";
import { listWorkflows, type WorkflowListItem } from "./core/workflows";
import {
  applyWorkflowDiff,
  computeCreateWorkflowDiff,
  computeDeleteWorkflowDiff,
  computeEditWorkflowDiff,
  isPathInsideWorkflowsDir,
  validateWorkflowContent,
  validateWorkflowName,
  workflowFileExists,
} from "./core/workflow-crud";
import { applyAgentStateDiff, computeAgentStateDiff } from "./core/agent-controls";
import {
  computeSkillOverrideDiff,
  applySkillOverrideDiff,
  settingsPathForScope,
  type SkillOverrideScope,
} from "./core/skill-overrides";
import {
  computeContentEditDiff,
  applyContentEditDiff,
  computeCreateSkillDiff,
  applyCreateSkillDiff,
  checkNameCollision,
  validateSkillName,
  computeDeleteSkillDiff,
  applyDeleteSkillDiff,
  computeRenameSkillDiff,
  applyRenameSkillDiff,
  hasOrphanableOverride,
  isPathInsideSkillsDir,
  SkillScopeError,
} from "./core/skill-crud";
import type { Diff } from "./core/diff";
import { tolerantParseJSON } from "./core/jsonc-edit";
import { applyDiff, computeFileDiff } from "./core/dry-run";
import {
  applyPluginSkillShadowPlan,
  computePluginSkillShadowPlan,
  type PluginSkillShadowPlan,
} from "./core/plugin-skill-shadows";
import {
  applySkillSourceControlDiff,
  computePluginEnablementDiff,
  computeSkillSourceDisableDiff,
  computeSkillSourceStateDiff,
} from "./core/skill-source-controls";
import { ProjectContextError, resolveProjectContext } from "./core/project-context";
import {
  NativeFolderPickerUnavailableError,
  pickProjectFolderMacOS,
} from "./core/project-folder-picker";
import {
  runClaudePluginOperation,
  type PluginOperationAction,
  type PluginOperationRunner,
  type PluginOperationScope,
} from "./core/plugin-operations";
import { listCatalogPlugins, type CatalogPluginItem } from "./core/plugin-catalog";
import { listMcpServers, type McpInventory, type McpPluginInput } from "./core/mcp";
import {
  applyMcpProjectOperation,
  parseMcpProjectOperation,
  planMcpProjectOperation,
} from "./core/mcp-mutations";
import {
  applyMcpSettingsToggle,
  planMcpSettingsToggle,
  type McpSettingsToggleOperation,
} from "./core/mcp-enablement";
import {
  mcpCliDefinitionSignature,
  mcpCliEditableDefinition,
  parseMcpCliOperation,
  planMcpCliOperation,
  runClaudeMcpOperation,
  type McpCliOperationRunner,
} from "./core/mcp-cli-operations";
import { listLspServers } from "./core/lsp";
import {
  planCustomLsp,
  runClaudeCustomLspInstall,
  type CustomLspInstallRunner,
  type CustomLspOperation,
  type ReviewedCustomLspOperation,
} from "./core/custom-lsp";
import { listMonitors } from "./core/monitors";
import { listChannels } from "./core/channels";
import {
  planCustomConnection,
  runClaudeCustomConnectionInstall,
  type CustomConnectionInstallRunner,
  type CustomConnectionOperation,
  type ReviewedCustomConnectionOperation,
} from "./core/custom-connections";
import {
  applyHookMutation,
  listHooks,
  parseHookMutationOperation,
  planHookMutation,
} from "./core/hooks";
import {
  applyPermissionMutation,
  listPermissions,
  parsePermissionMutationOperation,
  planPermissionMutation,
} from "./core/permissions";
import {
  applyMemoryMutation,
  listMemory,
  parseMemoryMutationOperation,
  planMemoryMutation,
  readMemoryContent,
} from "./core/memory";
import { buildEffectiveMemory } from "./core/effective-memory";
import {
  listAgentMemory,
  readAgentMemoryContent,
} from "./core/agent-memory";
import {
  applyModelMutation,
  listModelSettings,
  parseModelMutationOperation,
  planModelMutation,
} from "./core/model";
import {
  applyOutputStyleMutation,
  listOutputStyles,
  parseOutputStyleMutationOperation,
  planOutputStyleMutation,
  readOutputStyleContent,
} from "./core/output-styles";
import {
  applyStatuslineMutation,
  listStatuslines,
  parseStatuslineMutationOperation,
  planStatuslineMutation,
} from "./core/statusline";
import {
  applyThemeKeysMutation,
  listThemeKeys,
  parseThemeKeysMutationOperation,
  planThemeKeysMutation,
  readThemeContent,
} from "./core/theme-keys";
import { sanitizeSettingsPlanForClient } from "./core/settings-operations";
import {
  applySettingsMutation,
  listSettings,
  parseSettingsMutationOperation,
  planSettingsMutation,
} from "./core/settings-inventory";
import {
  applyMarketplaceMutation,
  listMarketplaces,
  parseMarketplaceMutationOperation,
  planMarketplaceMutation,
} from "./core/marketplaces";
import {
  applyWorktreeMutation,
  listWorktrees,
  parseWorktreeMutationOperation,
  planWorktreeMutation,
} from "./core/worktrees";

export interface ServerOptions {
  port: number;
  claudeDirOverride?: string;
  /** Serve the supplied production web bundle. Off in dev, where Vite serves the web app. */
  serveWebAssets?: boolean;
  /** URL path to built asset body. Compiled CLIs supply Bun-embedded files here. */
  webAssets?: ReadonlyMap<string, Blob>;
  /** Test seam for the native folder chooser. Production uses the macOS picker. */
  pickProjectFolder?: () => Promise<string | undefined>;
  /** Test seam for the Claude CLI. Production invokes it without a shell. */
  runPluginOperation?: PluginOperationRunner;
  /** Test seam for Claude-owned User and Local MCP mutations. */
  runMcpOperation?: McpCliOperationRunner;
  /** Test seam for validating, registering, and installing a ccstack-authored LSP plugin. */
  runCustomLspInstall?: CustomLspInstallRunner;
  /** Test seam for validating and installing ccstack-authored monitor/channel plugins. */
  runCustomConnectionInstall?: CustomConnectionInstallRunner;
}

/**
 * Build the Hono app. Single process, localhost-only (bound explicitly by the caller in
 * cli/src/index.ts — this module never binds a socket itself, so it stays testable).
 */
export function createApp(opts: ServerOptions) {
  const configRoot = resolveConfigRoot({ cliFlag: opts.claudeDirOverride });
  const pickProjectFolder = opts.pickProjectFolder ?? pickProjectFolderMacOS;
  const runPluginOperation = opts.runPluginOperation ?? runClaudePluginOperation;
  const runMcpOperation = opts.runMcpOperation ?? runClaudeMcpOperation;
  const runCustomLspInstall = opts.runCustomLspInstall ?? runClaudeCustomLspInstall;
  const runCustomConnectionInstall =
    opts.runCustomConnectionInstall ?? runClaudeCustomConnectionInstall;
  let pluginOperationInProgress = false;
  let mcpOperationInProgress = false;

  const app = new Hono();

  const resolveMcpInventory = (projectDir?: string, view?: string): McpInventory => {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const pluginInputs: McpPluginInput[] = listPlugins({ userDir: configRoot.path, projectDir, settingsSources })
      .filter((plugin) => plugin.installed && plugin.effectiveEnabled)
      .flatMap((plugin) => plugin.installs.map((install) => ({ pluginId: plugin.id, installPath: install.installPath })));
    const inventory = listMcpServers({
      userDir: configRoot.path,
      projectDir,
      projectLabel: projectDir ? projectDir.split("/").filter(Boolean).at(-1) : undefined,
      settingsSources,
      plugins: pluginInputs,
    });
    const servers = view === "project"
      ? inventory.servers.filter((server) => server.source.kind === "local" || server.source.kind === "project" || server.source.kind === "plugin")
      : inventory.servers.filter((server) => server.source.kind === "user" || server.source.kind === "plugin" || server.source.kind === "connector" || server.source.kind === "managed");
    return { ...inventory, servers };
  };

  const resolvePluginOwnedCopyComponent = (
    projectDir: string | undefined,
    selector: unknown,
  ) => {
    if (typeof selector !== "object" || selector === null) {
      throw new Error("A plugin component selector is required.");
    }
    const raw = selector as Record<string, unknown>;
    const pluginId = typeof raw.pluginId === "string" ? raw.pluginId : undefined;
    const kind = raw.kind === "skills" || raw.kind === "commands" ? raw.kind : undefined;
    const label = typeof raw.label === "string" ? raw.label : undefined;
    const componentKey = typeof raw.componentKey === "string" ? raw.componentKey : undefined;
    if (!pluginId || !kind || (!label && !componentKey)) {
      throw new Error("Plugin id, component kind, and component identity are required.");
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugin = listPlugins({ userDir: configRoot.path, projectDir, settingsSources })
      .find((candidate) => candidate.id === pluginId);
    if (!plugin) throw new Error("That plugin is no longer installed in this scope.");
    const candidates = listPluginComponents({
      userDir: configRoot.path,
      projectDir,
      settingsSources,
      plugin,
    }).components.filter((component) =>
      component.kind === kind &&
      (componentKey ? component.key === componentKey : component.label === label)
    );
    if (candidates.length !== 1) {
      throw new Error(candidates.length === 0
        ? "That file-backed plugin component is no longer available."
        : "This plugin component is ambiguous across installs; open it from the plugin inventory.");
    }
    return candidates[0]!;
  };

  const listCurrentPluginComponents = (projectDir: string | undefined) => {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return listPlugins({ userDir: configRoot.path, projectDir, settingsSources })
      .flatMap((plugin) => listPluginComponents({
        userDir: configRoot.path,
        projectDir,
        settingsSources,
        plugin,
      }).components);
  };

  const parsePluginOwnedCopyScope = (
    view: string | undefined,
    projectDir: string | undefined,
  ): PluginOwnedCopyScope => {
    if (view === "project") {
      if (!projectDir) throw new Error('view "project" requires ?projectDir=');
      return "project";
    }
    return "user";
  };

  const parsePluginOwnedCopyAction = (value: unknown): PluginOwnedCopyAction => {
    if (value === "adopt" || value === "reset" || value === "remove") return value;
    throw new Error("Plugin owned-copy action must be adopt, reset, or remove.");
  };

  app.get("/api/config-root", (c) => {
    return c.json({ path: configRoot.path, source: configRoot.source });
  });

  app.get("/api/health", (c) => {
    return c.json({
      status: "ok",
      service: "ccstack",
      configRoot: configRoot.path,
    });
  });

  app.get("/api/nav-counts", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") === "project" ? "project" : "user";
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }

    const counts: Record<string, number> = {};
    const unavailable: string[] = [];
    const count = (label: string, read: () => number) => {
      try {
        counts[label] = read();
      } catch {
        unavailable.push(label);
      }
    };
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugins = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);

    count("Skills", () => {
      const discovered = listSkills({
        userDir: configRoot.path,
        projectDir,
        installedPlugins,
        settingsSources,
      });
      return view === "project"
        ? discovered.filter((skill) => skill.source.kind === "project").length
        : discovered.length;
    });
    count("Plugins", () => plugins.filter((plugin) => plugin.installed).length);
    count("Commands", () => {
      const discovered = listCommands({
        userDir: configRoot.path,
        projectDir,
        installedPlugins,
        settingsSources,
      });
      return discovered.filter((command) =>
        view === "project"
          ? command.source.kind === "project"
          : command.source.kind !== "project"
      ).length;
    });
    count("Agents", () => {
      const discovered = listAgents({
        userDir: configRoot.path,
        projectDir,
        installedPlugins,
        settingsSources,
      });
      return discovered.filter((agent) =>
        view === "project"
          ? agent.source.kind === "project"
          : agent.source.kind !== "project"
      ).length;
    });
    count("Workflows", () => {
      const discovered = listWorkflows({
        userDir: configRoot.path,
        projectDir,
        installedPlugins,
      });
      return discovered.filter((workflow) =>
        view === "project"
          ? workflow.source.kind === "project"
          : workflow.source.kind !== "project"
      ).length;
    });
    count("MCP", () => resolveMcpInventory(projectDir, view).servers.length);
    count("LSP", () => listLspServers({
      userDir: configRoot.path,
      projectDir,
      plugins,
    }).servers.length);
    count("Monitors", () => listMonitors({ plugins }).monitors.length);
    count("Channels", () => listChannels({ plugins, settingsSources }).channels.length);
    count("Hooks", () => listHooks({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
      installedPlugins,
    }).hooks.length);
    count("Permissions", () => listPermissions({
      userDir: configRoot.path,
      projectDir,
      settingsSources,
    }).rules.length);
    count("Memory", () => listMemory({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
    }).files.length);
    count("Output styles", () => listOutputStyles({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
    }).styles.length);
    count("Settings", () => listSettings({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
    }).configuredCount);
    count("Marketplaces", () => listMarketplaces({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
      seedDirectory: process.env.CLAUDE_CODE_PLUGIN_SEED_DIR,
    }).marketplaces.length);
    count("Worktrees", () => listWorktrees({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
    }).runtime.length);

    return c.json({ counts, unavailable });
  });

  app.get("/api/settings", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") === "project" ? "project" : "user";
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      return c.json(listSettings({
        userDir: configRoot.path,
        projectDir,
        view,
        settingsSources,
      }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not load settings.",
      }, 400);
    }
  });

  app.post("/api/settings/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parseSettingsMutationOperation(await c.req.json().catch(() => undefined));
      const plan = planSettingsMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not preview the settings change.",
      }, 400);
    }
  });

  app.post("/api/settings/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body)
      || !("fingerprint" in body) || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseSettingsMutationOperation(body.operation);
      const result = applySettingsMutation(
        configRoot.path,
        projectDir,
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({
          error: "The settings file changed after review. Review the change again.",
          result,
        }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not apply the settings change.",
      }, 400);
    }
  });

  app.get("/api/marketplaces", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") === "project" ? "project" : "user";
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      return c.json(listMarketplaces({
        userDir: configRoot.path,
        projectDir,
        view,
        settingsSources: buildSettingsSources({ userDir: configRoot.path, projectDir }),
        seedDirectory: process.env.CLAUDE_CODE_PLUGIN_SEED_DIR,
      }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not load marketplaces.",
      }, 400);
    }
  });

  app.post("/api/marketplaces/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parseMarketplaceMutationOperation(
        await c.req.json().catch(() => undefined),
      );
      const plan = planMarketplaceMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not preview the marketplace change.",
      }, 400);
    }
  });

  app.post("/api/marketplaces/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body)
      || !("fingerprint" in body) || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseMarketplaceMutationOperation(body.operation);
      const result = applyMarketplaceMutation(
        configRoot.path,
        projectDir,
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({
          error: "The marketplace declaration changed after review. Review it again.",
          result,
        }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not apply the marketplace change.",
      }, 400);
    }
  });

  app.get("/api/worktrees", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") === "project" ? "project" : "user";
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      return c.json(listWorktrees({
        userDir: configRoot.path,
        projectDir,
        view,
        settingsSources: buildSettingsSources({ userDir: configRoot.path, projectDir }),
      }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not load worktree configuration.",
      }, 400);
    }
  });

  app.post("/api/worktrees/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parseWorktreeMutationOperation(
        await c.req.json().catch(() => undefined),
      );
      const plan = planWorktreeMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient(plan));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not preview the worktree change.",
      }, 400);
    }
  });

  app.post("/api/worktrees/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body)
      || !("fingerprint" in body) || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseWorktreeMutationOperation(body.operation);
      const result = applyWorktreeMutation(
        configRoot.path,
        projectDir,
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({
          error: "The worktree configuration changed after review. Review it again.",
          result,
        }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not apply the worktree change.",
      }, 400);
    }
  });

  app.get("/api/project-context", (c) => {
    try {
      return c.json(resolveProjectContext(c.req.query("path") ?? ""));
    } catch (error) {
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  app.get("/api/plugins", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json({
      plugins: listPlugins({ userDir: configRoot.path, projectDir, settingsSources }),
    });
  });

  app.get("/api/plugins/:id/components", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugin = listPlugins({ userDir: configRoot.path, projectDir, settingsSources })
      .find((candidate) => candidate.id === c.req.param("id"));
    if (!plugin) return c.json({ error: "Plugin not found in this scope." }, 404);
    return c.json(listPluginComponents({
      userDir: configRoot.path,
      projectDir,
      settingsSources,
      plugin,
    }));
  });

  app.get("/api/plugin-owned-copies", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const scope = parsePluginOwnedCopyScope(c.req.query("view"), projectDir);
      return c.json({
        records: listPluginOwnedCopies({
          userDir: configRoot.path,
          projectDir,
          scope,
          components: listCurrentPluginComponents(projectDir),
        }),
      });
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not inspect plugin-owned copies.",
      }, 400);
    }
  });

  app.post("/api/plugin-owned-copies/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const scope = parsePluginOwnedCopyScope(c.req.query("view"), projectDir);
      const body = await c.req.json().catch(() => undefined);
      if (typeof body !== "object" || body === null) {
        throw new Error("A plugin owned-copy operation is required.");
      }
      const record = body as Record<string, unknown>;
      const action = parsePluginOwnedCopyAction(record.action);
      const component = resolvePluginOwnedCopyComponent(projectDir, record.component);
      return c.json(planPluginOwnedCopy({
        userDir: configRoot.path,
        projectDir,
        scope,
        component,
      }, action));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not preview the plugin copy.",
      }, 400);
    }
  });

  app.post("/api/plugin-owned-copies/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const scope = parsePluginOwnedCopyScope(c.req.query("view"), projectDir);
      const body = await c.req.json().catch(() => undefined);
      if (typeof body !== "object" || body === null) {
        throw new Error("A reviewed plugin owned-copy operation is required.");
      }
      const record = body as Record<string, unknown>;
      const action = parsePluginOwnedCopyAction(record.action);
      if (typeof record.fingerprint !== "string") {
        throw new Error("A reviewed operation fingerprint is required.");
      }
      const component = resolvePluginOwnedCopyComponent(projectDir, record.component);
      const result = applyPluginOwnedCopy({
        userDir: configRoot.path,
        projectDir,
        scope,
        component,
      }, action, record.fingerprint);
      if (result.status === "conflict") {
        return c.json({ error: result.message, result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not apply the plugin copy.",
      }, 400);
    }
  });

  app.get("/api/lsp", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugins = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    return c.json(listLspServers({ userDir: configRoot.path, projectDir, plugins }));
  });

  app.get("/api/monitors", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugins = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    return c.json(listMonitors({ plugins }));
  });

  app.get("/api/channels", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const plugins = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    return c.json(listChannels({ plugins, settingsSources }));
  });

  app.get("/api/hooks", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    return c.json(listHooks({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
      installedPlugins,
    }));
  });

  app.post("/api/hooks/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parseHookMutationOperation(await c.req.json().catch(() => undefined));
      const plan = planHookMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the hook change." }, 400);
    }
  });

  app.post("/api/hooks/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseHookMutationOperation(body.operation);
      const result = applyHookMutation(configRoot.path, projectDir, operation, body.fingerprint);
      if (result.status === "conflict") {
        return c.json({ error: "The settings file changed after review. Review the hook change again.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the hook change." }, 400);
    }
  });

  app.get("/api/permissions", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json(listPermissions({ userDir: configRoot.path, projectDir, settingsSources }));
  });

  app.post("/api/permissions/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parsePermissionMutationOperation(await c.req.json().catch(() => undefined));
      const plan = planPermissionMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the permission change." }, 400);
    }
  });

  app.post("/api/permissions/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parsePermissionMutationOperation(body.operation);
      const result = applyPermissionMutation(configRoot.path, projectDir, operation, body.fingerprint);
      if (result.status === "conflict") {
        return c.json({ error: "The settings file changed after review. Review the permission change again.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the permission change." }, 400);
    }
  });

  app.get("/api/memory", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json(listMemory({ userDir: configRoot.path, projectDir, view, settingsSources }));
  });

  app.get("/api/memory/effective", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      return c.json(buildEffectiveMemory({
        userDir: configRoot.path,
        projectDir,
        directory: c.req.query("directory") || undefined,
        settingsSources,
      }));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not assemble effective memory.",
      }, 400);
    }
  });

  app.get("/api/memory/:id/content", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      return c.json(readMemoryContent(
        { userDir: configRoot.path, projectDir, view, settingsSources },
        c.req.param("id"),
        configRoot.homeDir,
      ));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not read this memory file." }, 404);
    }
  });

  const resolveAgentMemory = (projectDir: string | undefined, view: string | undefined) => {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const discovered = listAgents({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    });
    const agents = view === "project"
      ? discovered.filter((agent) => agent.source.kind === "project")
      : discovered.filter((agent) => agent.source.kind !== "project");
    return {
      userDir: configRoot.path,
      projectDir,
      view,
      agents,
    };
  };

  app.get("/api/agent-memory", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    return c.json(listAgentMemory(resolveAgentMemory(projectDir, view)));
  });

  app.get("/api/agent-memory/:id/content", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    try {
      return c.json(readAgentMemoryContent(
        resolveAgentMemory(projectDir, view),
        c.req.param("id"),
      ));
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not read this agent-memory file.",
      }, 404);
    }
  });

  app.post("/api/memory/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const operation = parseMemoryMutationOperation(await c.req.json().catch(() => undefined));
      return c.json(sanitizeSettingsPlanForClient(planMemoryMutation(
        configRoot.path,
        projectDir,
        view,
        settingsSources,
        operation,
      )));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the memory change." }, 400);
    }
  });

  app.post("/api/memory/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const operation = parseMemoryMutationOperation(body.operation);
      const result = applyMemoryMutation(
        configRoot.path,
        projectDir,
        view,
        settingsSources,
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({ error: "The memory or settings file changed after review. Review the change again.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the memory change." }, 400);
    }
  });

  app.get("/api/model", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json(listModelSettings({ userDir: configRoot.path, projectDir, settingsSources }));
  });

  app.post("/api/model/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const operation = parseModelMutationOperation(await c.req.json().catch(() => undefined));
      const plan = planModelMutation(configRoot.path, projectDir, settingsSources, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the model change." }, 400);
    }
  });

  app.post("/api/model/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const operation = parseModelMutationOperation(body.operation);
      const result = applyModelMutation(configRoot.path, projectDir, settingsSources, operation, body.fingerprint);
      if (result.status === "conflict") {
        return c.json({ error: "The settings file changed after review. Review the model change again.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the model change." }, 400);
    }
  });

  app.get("/api/output-styles", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json(listOutputStyles({
      userDir: configRoot.path,
      projectDir,
      view,
      settingsSources,
    }));
  });

  app.get("/api/output-styles/:id/content", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      return c.json(readOutputStyleContent(
        { userDir: configRoot.path, projectDir, view, settingsSources },
        c.req.param("id"),
      ));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not read this output style." }, 404);
    }
  });

  app.post("/api/output-styles/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    try {
      const operation = parseOutputStyleMutationOperation(await c.req.json().catch(() => undefined));
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const plan = planOutputStyleMutation(
        { userDir: configRoot.path, projectDir, view, settingsSources },
        operation,
      );
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the output style change." }, 400);
    }
  });

  app.post("/api/output-styles/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseOutputStyleMutationOperation(body.operation);
      const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
      const result = applyOutputStyleMutation(
        { userDir: configRoot.path, projectDir, view, settingsSources },
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({ error: "The output style or settings file changed after review.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the output style change." }, 400);
    }
  });

  app.get("/api/statusline", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    return c.json(listStatuslines({ userDir: configRoot.path, projectDir, settingsSources }));
  });

  app.post("/api/statusline/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const operation = parseStatuslineMutationOperation(await c.req.json().catch(() => undefined));
      const plan = planStatuslineMutation(configRoot.path, projectDir, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the statusline change." }, 400);
    }
  });

  app.post("/api/statusline/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseStatuslineMutationOperation(body.operation);
      const result = applyStatuslineMutation(configRoot.path, projectDir, operation, body.fingerprint);
      if (result.status === "conflict") {
        return c.json({ error: "The settings file changed after review.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the statusline change." }, 400);
    }
  });

  app.get("/api/theme-keys", (c) => {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path });
    return c.json(listThemeKeys({ userDir: configRoot.path, settingsSources }));
  });

  app.get("/api/theme-keys/themes/:id/content", (c) => {
    try {
      const settingsSources = buildSettingsSources({ userDir: configRoot.path });
      return c.json(readThemeContent(
        { userDir: configRoot.path, settingsSources },
        c.req.param("id"),
      ));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not read this theme." }, 404);
    }
  });

  app.post("/api/theme-keys/operations/preview", async (c) => {
    try {
      const operation = parseThemeKeysMutationOperation(await c.req.json().catch(() => undefined));
      const settingsSources = buildSettingsSources({ userDir: configRoot.path });
      const plan = planThemeKeysMutation({ userDir: configRoot.path, settingsSources }, operation);
      return c.json(sanitizeSettingsPlanForClient({ ...plan, operation }));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview the appearance change." }, 400);
    }
  });

  app.post("/api/theme-keys/operations/apply", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseThemeKeysMutationOperation(body.operation);
      const settingsSources = buildSettingsSources({ userDir: configRoot.path });
      const result = applyThemeKeysMutation(
        { userDir: configRoot.path, settingsSources },
        operation,
        body.fingerprint,
      );
      if (result.status === "conflict") {
        return c.json({ error: "The theme, keybindings, or settings file changed after review.", result }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply the appearance change." }, 400);
    }
  });

  app.post("/api/connections/custom/preview", async (c) => {
    try {
      const body = (await c.req.json()) as { operation?: CustomConnectionOperation };
      if (!body.operation) return c.json({ error: "operation is required" }, 400);
      const projectDir = body.operation.projectDir
        ? resolveProjectContext(body.operation.projectDir).dir
        : undefined;
      return c.json(planCustomConnection(configRoot.path, {
        ...body.operation,
        projectDir,
      }));
    } catch (error) {
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      return c.json({
        error: error instanceof Error ? error.message : "Could not prepare this connection plugin.",
      }, 400);
    }
  });

  app.post("/api/connections/custom/apply", async (c) => {
    if (pluginOperationInProgress) {
      return c.json({ error: "Another plugin operation is still running. Try again when it finishes." }, 409);
    }
    try {
      const body = (await c.req.json()) as {
        operation?: ReviewedCustomConnectionOperation;
        fingerprint?: string;
      };
      if (!body.operation || !body.fingerprint) {
        return c.json({ error: "reviewed operation and fingerprint are required" }, 400);
      }
      const projectDir = body.operation.projectDir
        ? resolveProjectContext(body.operation.projectDir).dir
        : undefined;
      const plan = planCustomConnection(configRoot.path, {
        ...body.operation,
        projectDir,
      });
      if (plan.fingerprint !== body.fingerprint) {
        return c.json({
          error: "The authored connection source changed after review. Review the operation again.",
        }, 409);
      }
      const writeResult = applyDiff(plan.diff);
      if (writeResult.status === "conflict") {
        return c.json({
          error: "The authored connection source changed after review. Review the operation again.",
          result: writeResult,
        }, 409);
      }

      pluginOperationInProgress = true;
      try {
        let result;
        try {
          result = await runCustomConnectionInstall(plan, configRoot.path);
        } catch (error) {
          if (writeResult.status === "applied") {
            const changed = new Set(writeResult.changedFiles);
            applyDiff({
              summary: `Roll back failed custom ${plan.operation.kind} operation`,
              files: plan.diff.files
                .filter((file) => changed.has(file.path))
                .map((file) => ({ path: file.path, before: file.after, after: file.before })),
            });
          }
          return c.json({
            error: error instanceof Error ? error.message : "Could not run the Claude plugin commands.",
          }, 502);
        }
        if (result.exitCode !== 0) {
          if (result.cleanupSucceeded && writeResult.status === "applied") {
            const changed = new Set(writeResult.changedFiles);
            applyDiff({
              summary: `Roll back failed custom ${plan.operation.kind} operation`,
              files: plan.diff.files
                .filter((file) => changed.has(file.path))
                .map((file) => ({ path: file.path, before: file.after, after: file.before })),
            });
          }
          return c.json({
            error: result.stderr || result.stdout || `Claude exited with status ${result.exitCode}.`,
            output: result.stdout,
          }, 502);
        }
        return c.json({
          pluginId: plan.pluginId,
          sourceRoot: plan.sourceRoot,
          output: result.stdout,
          effect: "new-session",
        });
      } finally {
        pluginOperationInProgress = false;
      }
    } catch (error) {
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      return c.json({
        error: error instanceof Error ? error.message : "Could not apply this connection plugin.",
      }, 400);
    }
  });

  app.post("/api/lsp/custom/preview", async (c) => {
    try {
      const body = (await c.req.json()) as { operation?: CustomLspOperation };
      if (!body.operation) return c.json({ error: "operation is required" }, 400);
      const projectDir = body.operation.projectDir
        ? resolveProjectContext(body.operation.projectDir).dir
        : undefined;
      return c.json(planCustomLsp(configRoot.path, {
        ...body.operation,
        projectDir,
      }));
    } catch (error) {
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      return c.json({
        error: error instanceof Error ? error.message : "Could not prepare this custom LSP.",
      }, 400);
    }
  });

  app.post("/api/lsp/custom/apply", async (c) => {
    if (pluginOperationInProgress) {
      return c.json({ error: "Another plugin operation is still running. Try again when it finishes." }, 409);
    }
    try {
      const body = (await c.req.json()) as {
        operation?: ReviewedCustomLspOperation;
        fingerprint?: string;
      };
      if (!body.operation || !body.fingerprint) {
        return c.json({ error: "reviewed operation and fingerprint are required" }, 400);
      }
      const projectDir = body.operation.projectDir
        ? resolveProjectContext(body.operation.projectDir).dir
        : undefined;
      const plan = planCustomLsp(configRoot.path, {
        ...body.operation,
        projectDir,
      });
      if (plan.fingerprint !== body.fingerprint) {
        return c.json({
          error: "The custom LSP source changed after review. Review the operation again.",
        }, 409);
      }

      const writeResult = applyDiff(plan.diff);
      if (writeResult.status === "conflict") {
        return c.json({
          error: "The custom LSP source changed after review. Review the operation again.",
          result: writeResult,
        }, 409);
      }

      pluginOperationInProgress = true;
      try {
        let result;
        try {
          result = await runCustomLspInstall(plan, configRoot.path);
        } catch (error) {
          if (writeResult.status === "applied") {
            const changed = new Set(writeResult.changedFiles);
            applyDiff({
              summary: `Roll back failed custom LSP '${plan.operation.definition.name}' creation`,
              files: plan.diff.files
                .filter((file) => changed.has(file.path))
                .map((file) => ({ path: file.path, before: file.after, after: file.before })),
            });
          }
          return c.json({
            error: error instanceof Error ? error.message : "Could not run the Claude plugin commands.",
          }, 502);
        }
        if (result.exitCode !== 0) {
          if (result.cleanupSucceeded && writeResult.status === "applied") {
            const changed = new Set(writeResult.changedFiles);
            applyDiff({
              summary: `Roll back failed custom LSP '${plan.operation.definition.name}' creation`,
              files: plan.diff.files
                .filter((file) => changed.has(file.path))
                .map((file) => ({
                  path: file.path,
                  before: file.after,
                  after: file.before,
                })),
            });
          }
          return c.json({
            error: result.stderr || result.stdout || `Claude exited with status ${result.exitCode}.`,
            output: result.stdout,
          }, 502);
        }
        return c.json({
          pluginId: plan.pluginId,
          sourceRoot: plan.sourceRoot,
          output: result.stdout,
          effect: "new-session",
        });
      } finally {
        pluginOperationInProgress = false;
      }
    } catch (error) {
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      return c.json({
        error: error instanceof Error ? error.message : "Could not create this custom LSP.",
      }, 400);
    }
  });

  app.get("/api/plugin-catalog", (c) => {
    return c.json({ plugins: listCatalogPlugins(configRoot.path) });
  });

  app.post("/api/project-context/pick", async (c) => {
    try {
      const selectedPath = await pickProjectFolder();
      if (!selectedPath) return c.json({ cancelled: true as const });
      return c.json({ cancelled: false as const, ...resolveProjectContext(selectedPath) });
    } catch (error) {
      if (error instanceof NativeFolderPickerUnavailableError) {
        return c.json({ error: error.message }, 501);
      }
      if (error instanceof ProjectContextError) return c.json({ error: error.message }, 400);
      return c.json(
        { error: error instanceof Error ? error.message : "Could not open the native folder picker." },
        500,
      );
    }
  });

  // R1u — Skills read model. `?projectDir=` is explicit rather than guessed from the server's
  // cwd: the UI resolves a user-chosen folder through /api/project-context, then threads that
  // canonical root through every project-aware read and write.
  app.get("/api/skills", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    const includePluginId = c.req.query("includePluginId") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const discoveredSkills = listSkills({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    });
    // A projectDir supplies settings context to discovery, but it does not by itself mean
    // "show everything visible from this project". The Skills screen's Project scope is a
    // management view for project-owned definitions only, so exclude personal and plugin
    // sources from that response. Other routes intentionally retain the complete discovery
    // set so project-level overrides can still resolve their target safely.
    const skills = view === "project"
      ? discoveredSkills.filter((skill) =>
        skill.source.kind === "project"
        || (skill.source.kind === "plugin" && skill.source.pluginId === includePluginId))
      : discoveredSkills;
    return c.json({ skills });
  });

  app.get("/api/commands", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    const includePluginId = c.req.query("includePluginId") || undefined;
    if (view === "project" && !projectDir) {
      return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const discoveredCommands = listCommands({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    });
    const commands = view === "project"
      ? discoveredCommands.filter((command) =>
        command.source.kind === "project"
        || (command.source.kind === "plugin" && command.source.pluginId === includePluginId))
      : discoveredCommands.filter((command) => command.source.kind !== "project");
    return c.json({ commands });
  });

  app.get("/api/agents", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    const includePluginId = c.req.query("includePluginId") || undefined;
    if (view === "project" && !projectDir) return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const discovered = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const agents = view === "project"
      ? discovered.filter((agent) =>
        agent.source.kind === "project"
        || (agent.source.kind === "plugin" && agent.source.pluginId === includePluginId))
      : discovered.filter((agent) => agent.source.kind !== "project");
    return c.json({ agents });
  });

  app.get("/api/workflows", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const discovered = listWorkflows({ userDir: configRoot.path, projectDir, installedPlugins });
    const workflows = view === "project"
      ? discovered.filter((workflow) => workflow.source.kind === "project")
      : discovered.filter((workflow) => workflow.source.kind !== "project");
    return c.json({ workflows });
  });

  app.get("/api/mcp", (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const view = c.req.query("view") || undefined;
    if (view === "project" && !projectDir) return c.json({ error: 'view "project" requires ?projectDir=' }, 400);
    return c.json(resolveMcpInventory(projectDir, view));
  });

  const resolveMcpToggle = (raw: unknown, projectDir?: string) => {
    if (typeof raw !== "object" || raw === null || !("id" in raw) || !("enabled" in raw)
      || typeof raw.id !== "string" || typeof raw.enabled !== "boolean") {
      throw new Error("MCP server id and enabled state are required.");
    }
    const inventory = resolveMcpInventory(projectDir, projectDir ? "project" : undefined);
    const item = inventory.servers.find((server) => server.id === raw.id);
    if (!item) throw new Error("That MCP server is no longer available in this scope.");
    if (!item.enablement.canToggle || !item.enablement.mechanism) {
      throw new Error(item.enablement.reason ?? "This MCP server cannot be toggled here.");
    }
    if (item.enablement.mechanism === "project-access") {
      if (!projectDir) throw new Error("Project MCP access requires a selected project.");
      const operation = {
        action: "access" as const,
        name: item.name,
        state: raw.enabled ? "approved" as const : "rejected" as const,
      };
      return { item, operation, plan: planMcpProjectOperation(projectDir, operation) };
    }
    const operation: McpSettingsToggleOperation = {
      name: item.name,
      registeredName: item.registeredName,
      enabled: raw.enabled,
    };
    return { item, operation, plan: planMcpSettingsToggle(configRoot.path, projectDir, operation) };
  };

  app.post("/api/mcp/enablement/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      return c.json(resolveMcpToggle(await c.req.json().catch(() => undefined), projectDir).plan.preview);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview MCP enablement." }, 400);
    }
  });

  app.post("/api/mcp/enablement/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const resolved = resolveMcpToggle(body.operation, projectDir);
      const result = resolved.item.enablement.mechanism === "project-access"
        ? applyMcpProjectOperation(projectDir!, resolved.operation as ReturnType<typeof parseMcpProjectOperation>, body.fingerprint)
        : applyMcpSettingsToggle(
            configRoot.path,
            projectDir,
            resolved.operation as McpSettingsToggleOperation,
            body.fingerprint,
          );
      if (result.status === "conflict") {
        return c.json({ status: "conflict" as const, error: "The target file changed after review. Reload and try again." }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply MCP enablement." }, 400);
    }
  });

  app.post("/api/mcp/project/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    if (!projectDir) return c.json({ error: "MCP project operations require ?projectDir=" }, 400);
    try {
      const operation = parseMcpProjectOperation(await c.req.json().catch(() => undefined));
      return c.json(planMcpProjectOperation(projectDir, operation).preview);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview MCP change." }, 400);
    }
  });

  app.post("/api/mcp/project/operations/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    if (!projectDir) return c.json({ error: "MCP project operations require ?projectDir=" }, 400);
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }
    try {
      const operation = parseMcpProjectOperation(body.operation);
      const result = applyMcpProjectOperation(projectDir, operation, body.fingerprint);
      if (result.status === "conflict") {
        return c.json({ status: "conflict" as const, error: "The target file changed after review. Reload and try again." }, 409);
      }
      return c.json(result);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not apply MCP change." }, 400);
    }
  });

  const resolveMcpCliPlan = (rawOperation: unknown, projectDir?: string) => {
    const operation = parseMcpCliOperation(rawOperation);
    if (operation.scope === "local" && !projectDir) {
      throw new Error("Local MCP operations require a selected project.");
    }
    const signature = mcpCliDefinitionSignature(
      configRoot.path,
      operation.scope,
      operation.name,
      projectDir,
    );
    const originalDefinition = operation.action === "replace"
      ? mcpCliEditableDefinition(configRoot.path, operation.scope, operation.name, projectDir)
      : undefined;
    return planMcpCliOperation(operation, signature, originalDefinition);
  };

  app.post("/api/mcp/cli/operations/preview", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    try {
      const plan = resolveMcpCliPlan(await c.req.json().catch(() => undefined), projectDir);
      return c.json(plan.preview);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not preview MCP change." }, 400);
    }
  });

  app.post("/api/mcp/cli/operations/apply", async (c) => {
    if (mcpOperationInProgress) {
      return c.json({ error: "Another MCP operation is still running. Try again when it finishes." }, 409);
    }
    const projectDir = c.req.query("projectDir") || undefined;
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null || !("operation" in body) || !("fingerprint" in body)
      || typeof body.fingerprint !== "string") {
      return c.json({ error: "operation and fingerprint are required" }, 400);
    }

    let plan: ReturnType<typeof resolveMcpCliPlan>;
    try {
      plan = resolveMcpCliPlan(body.operation, projectDir);
      if (body.fingerprint !== plan.preview.fingerprint) {
        return c.json({ error: "This MCP definition changed after review. Review it again." }, 409);
      }
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not prepare MCP change." }, 400);
    }

    mcpOperationInProgress = true;
    try {
      const operation = plan.operation;
      const result = operation.action === "replace"
        ? await runMcpOperation({
            ...operation,
            userDir: configRoot.path,
            projectDir,
            originalDefinition: plan.originalDefinition!,
          })
        : await runMcpOperation({
            ...operation,
            userDir: configRoot.path,
            projectDir,
          });
      if (result.exitCode !== 0) {
        return c.json({
          error: result.stderr || result.stdout || `Claude exited with status ${result.exitCode}.`,
          output: result.stdout,
        }, 502);
      }
      const signature = mcpCliDefinitionSignature(
        configRoot.path,
        operation.scope,
        operation.name,
        projectDir,
      );
      const confirmed = operation.action === "create"
        ? Boolean(signature)
        : operation.action === "replace"
          ? Boolean(signature) && signature !== plan.currentSignature
          : !signature;
      if (!confirmed) {
        return c.json({
          error: `Claude completed the operation, but its ${operation.scope} MCP registry did not confirm the change.`,
          output: result.stdout,
        }, 502);
      }
      return c.json({ status: "applied" as const, output: result.stdout });
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not run the Claude MCP command.",
      }, 502);
    } finally {
      mcpOperationInProgress = false;
    }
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

  app.get("/api/commands/:id/content", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const commands = listCommands({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = commands.find((command) => command.surface.path === id);
    if (!match) return c.json({ error: "not found" }, 404);
    try {
      return c.json({ content: readFileSync(match.surface.realPath, "utf8") });
    } catch {
      return c.json({ error: "could not read file" }, 500);
    }
  });

  app.get("/api/agents/:id/content", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = agents.find((agent) => agent.surface.path === id);
    if (!match) return c.json({ error: "not found" }, 404);
    try { return c.json({ content: readFileSync(match.surface.realPath, "utf8") }); }
    catch { return c.json({ error: "could not read file" }, 500); }
  });

  app.get("/api/workflows/:id/content", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const workflows = listWorkflows({ userDir: configRoot.path, projectDir, installedPlugins });
    const match = workflows.find((workflow) => workflow.surface.path === id);
    if (!match) return c.json({ error: "not found" }, 404);
    try { return c.json({ content: readFileSync(match.surface.realPath, "utf8") }); }
    catch { return c.json({ error: "could not read file" }, 500); }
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
  ): { error: { message: string; status: 404 | 400 } } | { item: SkillListItem } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = skills.find((s) => s.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    return { item: match };
  }

  function diffKeepsOverride(diff: Diff, invocationName: string): boolean {
    const after = diff.files[0]?.after;
    if (!after) return false;
    const { value } = tolerantParseJSON(after);
    const root = value as Record<string, unknown> | undefined;
    const overrides = root?.skillOverrides as Record<string, unknown> | undefined;
    return overrides !== undefined && Object.prototype.hasOwnProperty.call(overrides, invocationName);
  }

  function shadowPlanFor(item: SkillListItem, diff: Diff): PluginSkillShadowPlan {
    if (!item.isPluginSkill || item.source.kind !== "plugin" || !item.pluginControl) {
      return { action: "none" };
    }
    return computePluginSkillShadowPlan({
      userDir: configRoot.path,
      invocationName: item.invocationName,
      pluginId: item.source.pluginId,
      pluginRoot: item.pluginControl.pluginRoot,
      originalSkillDir: item.pluginControl.originalSkillDir,
      currentKind: item.pluginControl.kind,
      desiredOverridePresent: diffKeepsOverride(diff, item.invocationName),
    });
  }

  function parseScope(raw: string | undefined): SkillOverrideScope | undefined {
    if (raw === "user" || raw === "project" || raw === "local") return raw;
    return undefined;
  }

  function parseState(raw: string | undefined): SkillOverrideState | undefined {
    if (raw === "on" || raw === "name-only" || raw === "user-invocable-only" || raw === "off") return raw;
    return undefined;
  }

  function resolveCommandForState(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | { item: CommandListItem } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const commands = listCommands({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = commands.find((command) => command.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginCommand) {
      return {
        error: {
          message: "ccstack cannot safely override a plugin-owned command independently. Disable the plugin to remove all of its components.",
          status: 400,
        },
      };
    }
    return { item: match };
  }

  app.post("/api/commands/:id/skill-override/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveCommandForState(id, projectDir);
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
    return c.json({
      diff: computeSkillOverrideDiff({
        target: { scope, scopeDir: scopeDir! },
        skillName: resolved.item.invocationName,
        state: state ?? "on",
        remove,
      }),
    });
  });

  app.post("/api/commands/:id/skill-override/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveCommandForState(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const scope = parseScope(c.req.query("scope") || undefined) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this scope" }, 400);
    }
    return c.json({ result: applySkillOverrideDiff(body.diff) });
  });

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
      skillName: resolved.item.invocationName,
      state: state ?? "on",
      remove,
    });
    try {
      return c.json({ diff, shadowPlan: shadowPlanFor(resolved.item, diff) });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "could not prepare plugin skill override" }, 400);
    }
  });

  app.post("/api/skills/:id/skill-override/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: unknown; shadowPlan?: unknown };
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
    const pathsMatch = diff.files.length === 1 && diff.files.every((f) => f.path === expectedPath);
    if (!pathsMatch) {
      return c.json({ error: "diff targets an unexpected path for this scope" }, 400);
    }

    let expectedPlan: PluginSkillShadowPlan;
    try {
      expectedPlan = shadowPlanFor(resolved.item, diff);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "could not validate plugin skill override" }, 400);
    }
    if (JSON.stringify(body.shadowPlan ?? { action: "none" }) !== JSON.stringify(expectedPlan)) {
      return c.json({ error: "shadow plan does not match the current plugin skill state" }, 409);
    }

    try {
      if (expectedPlan.action === "create") {
        const shadowFiles = applyPluginSkillShadowPlan(configRoot.path, expectedPlan);
        let result;
        try {
          result = applySkillOverrideDiff(diff);
        } catch (error) {
          applyPluginSkillShadowPlan(configRoot.path, { action: "remove", marker: expectedPlan.marker });
          throw error;
        }
        if (result.status === "conflict") {
          applyPluginSkillShadowPlan(configRoot.path, { action: "remove", marker: expectedPlan.marker });
          return c.json({ result });
        }
        return c.json({
          result: result.status === "no-op"
            ? { status: "applied", changedFiles: shadowFiles }
            : { ...result, changedFiles: [...result.changedFiles, ...shadowFiles] },
        });
      }

      const result = applySkillOverrideDiff(diff);
      if (result.status === "conflict") return c.json({ result });
      const shadowFiles = applyPluginSkillShadowPlan(configRoot.path, expectedPlan);
      if (shadowFiles.length === 0) return c.json({ result });
      return c.json({
        result: result.status === "no-op"
          ? { status: "applied", changedFiles: shadowFiles }
          : { ...result, changedFiles: [...result.changedFiles, ...shadowFiles] },
      });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "could not apply plugin skill override" }, 500);
    }
  });

  // ---- Source-level controls --------------------------------------------------------------
  // A source-level skill state is a bulk skillOverrides write. Plugin skill definitions need
  // the same managed-shadow fallback as an individual plugin skill, but this does NOT disable
  // the whole plugin or affect its agents/hooks/MCP servers; that stays on the plugin route.

  function sourceKeyForSkill(item: SkillListItem): string {
    switch (item.source.kind) {
      case "personal":
        return "personal";
      case "project":
        return `project:${item.source.label}`;
      case "plugin":
        return `plugin:${item.source.pluginId}`;
    }
  }

  function resolveSkillSource(key: string, projectDir: string | undefined) {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const items = skills.filter((item) => sourceKeyForSkill(item) === key);
    if (items.length === 0) return undefined;
    return { items, sourceName: key === "personal" ? "Personal" : key.replace(/^[^:]+:/, "") };
  }

  function sourceShadowPlans(items: SkillListItem[], diff: Diff): PluginSkillShadowPlan[] {
    return items
      .filter((item) => item.isPluginSkill)
      .map((item) => shadowPlanFor(item, diff))
      .filter((plan) => plan.action !== "none");
  }

  function applySourceStateChange(items: SkillListItem[], diff: Diff) {
    const plans = sourceShadowPlans(items, diff);
    const creates = plans.filter(
      (plan): plan is Extract<PluginSkillShadowPlan, { action: "create" }> => plan.action === "create",
    );
    const removes = plans.filter(
      (plan): plan is Extract<PluginSkillShadowPlan, { action: "remove" }> => plan.action === "remove",
    );
    const shadowFiles: string[] = [];
    const appliedCreates: typeof creates = [];

    const rollbackCreates = () => {
      for (const plan of [...appliedCreates].reverse()) {
        applyPluginSkillShadowPlan(configRoot.path, { action: "remove", marker: plan.marker });
      }
      appliedCreates.length = 0;
    };

    try {
      for (const plan of creates) {
        shadowFiles.push(...applyPluginSkillShadowPlan(configRoot.path, plan));
        appliedCreates.push(plan);
      }
      const result = applySkillSourceControlDiff(diff);
      if (result.status === "conflict") {
        rollbackCreates();
        return result;
      }
      for (const plan of removes) {
        shadowFiles.push(...applyPluginSkillShadowPlan(configRoot.path, plan));
      }
      if (shadowFiles.length === 0) return result;
      return result.status === "no-op"
        ? { status: "applied" as const, changedFiles: shadowFiles }
        : { ...result, changedFiles: [...result.changedFiles, ...shadowFiles] };
    } catch (error) {
      rollbackCreates();
      throw error;
    }
  }

  app.post("/api/skill-sources/:key/state/diff", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveSkillSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown; scope?: string };
    if (typeof body.enabled !== "boolean") {
      return c.json({ error: "enabled must be a boolean" }, 400);
    }
    const scope = parseScope(body.scope) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const names = [...new Set(source.items.map((item) => item.invocationName))];
    const diff = computeSkillSourceStateDiff({
      target: { scope, scopeDir: scopeDir! },
      sourceName: source.sourceName,
      skillNames: names,
      enabled: body.enabled,
      enableMode: scope === "user" ? "inherit" : "explicit-on",
    });
    try {
      return c.json({ diff, affectedCount: names.length, shadowPlans: sourceShadowPlans(source.items, diff) });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "could not prepare source state" }, 400);
    }
  });

  app.post("/api/skill-sources/:key/state/apply", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveSkillSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const scope = parseScope(c.req.query("scope") || undefined) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this source" }, 400);
    }
    try {
      return c.json({ result: applySourceStateChange(source.items, body.diff) });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "could not apply source state" }, 500);
    }
  });

  app.post("/api/skill-sources/:key/disable/diff", (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveSkillSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    if (source.items.some((item) => item.isPluginSkill)) {
      return c.json({ error: "plugin sources must use the plugin enablement route" }, 400);
    }

    const diff = computeSkillSourceDisableDiff({
      target: { scope: "user", scopeDir: configRoot.path },
      sourceName: source.sourceName,
      skillNames: source.items.map((item) => item.invocationName),
    });
    return c.json({ diff, affectedCount: new Set(source.items.map((item) => item.invocationName)).size });
  });

  app.post("/api/skill-sources/:key/disable/apply", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveSkillSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    if (source.items.some((item) => item.isPluginSkill)) {
      return c.json({ error: "plugin sources must use the plugin enablement route" }, 400);
    }

    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const expectedPath = settingsPathForScope({ scope: "user", scopeDir: configRoot.path });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this source" }, 400);
    }

    return c.json({ result: applySkillSourceControlDiff(body.diff) });
  });

  function sourceKeyForCommand(item: CommandListItem): string {
    switch (item.source.kind) {
      case "personal":
        return "personal";
      case "project":
        return `project:${item.source.label}`;
      case "plugin":
        return `plugin:${item.source.pluginId}`;
    }
  }

  function resolveCommandSource(key: string, projectDir: string | undefined) {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const commands = listCommands({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const items = commands.filter((item) => sourceKeyForCommand(item) === key);
    if (items.length === 0) return undefined;
    if (items.some((item) => item.isPluginCommand)) return { items, unsupported: true as const };
    return {
      items,
      unsupported: false as const,
      sourceName: key === "personal" ? "Personal commands" : `${key.replace(/^[^:]+:/, "")} commands`,
    };
  }

  app.post("/api/command-sources/:key/state/diff", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveCommandSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    if (source.unsupported) {
      return c.json({ error: "Plugin commands cannot be disabled independently from their plugin." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown; scope?: string };
    if (typeof body.enabled !== "boolean") return c.json({ error: "enabled must be a boolean" }, 400);
    const scope = parseScope(body.scope) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const names = [...new Set(source.items.map((item) => item.invocationName))];
    const diff = computeSkillSourceStateDiff({
      target: { scope, scopeDir: scopeDir! },
      sourceName: source.sourceName,
      skillNames: names,
      enabled: body.enabled,
      enableMode: scope === "user" ? "inherit" : "explicit-on",
    });
    return c.json({ diff, affectedCount: names.length });
  });

  app.post("/api/command-sources/:key/state/apply", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const source = resolveCommandSource(key, projectDir);
    if (!source) return c.json({ error: "source not found" }, 404);
    if (source.unsupported) {
      return c.json({ error: "Plugin commands cannot be disabled independently from their plugin." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const scope = parseScope(c.req.query("scope") || undefined) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) {
      return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    }
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this source" }, 400);
    }
    return c.json({ result: applySkillSourceControlDiff(body.diff) });
  });

  function sourceKeyForAgent(item: AgentListItem): string {
    if (item.source.kind === "personal") return "personal";
    if (item.source.kind === "project") return `project:${item.source.label}`;
    return `plugin:${item.source.pluginId}`;
  }

  function resolveAgentStateTarget(id: string, projectDir: string | undefined) {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const item = agents.find((agent) => agent.surface.path === id);
    if (!item) return undefined;
    return { item, settingsSources };
  }

  app.post("/api/agents/:id/state/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveAgentStateTarget(id, projectDir);
    if (!resolved) return c.json({ error: "not found" }, 404);
    if (resolved.item.isPluginAgent) return c.json({ error: "Plugin agents follow whole-plugin enablement." }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown; scope?: string };
    if (typeof body.enabled !== "boolean") return c.json({ error: "enabled must be a boolean" }, 400);
    const scope = parseScope(body.scope) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    return c.json({ diff: computeAgentStateDiff({
      target: { scope, scopeDir: scopeDir! },
      agentNames: [resolved.item.invocationName],
      enabled: body.enabled,
      summary: `${body.enabled ? "Enable" : "Disable"} agent '${resolved.item.invocationName}'`,
    }) });
  });

  app.post("/api/agents/:id/state/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = resolveAgentStateTarget(id, projectDir);
    if (!resolved) return c.json({ error: "not found" }, 404);
    if (resolved.item.isPluginAgent) return c.json({ error: "Plugin agents follow whole-plugin enablement." }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) return c.json({ error: "missing diff in request body" }, 400);
    const scope = parseScope(c.req.query("scope") || undefined) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this scope" }, 400);
    }
    return c.json({ result: applyAgentStateDiff(body.diff) });
  });

  app.post("/api/agent-sources/:key/state/diff", async (c) => {
    const key = c.req.param("key");
    const projectDir = c.req.query("projectDir") || undefined;
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const items = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources })
      .filter((item) => sourceKeyForAgent(item) === key);
    if (items.length === 0) return c.json({ error: "source not found" }, 404);
    if (items.some((item) => item.isPluginAgent)) return c.json({ error: "Plugin agents follow whole-plugin enablement." }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown; scope?: string };
    if (typeof body.enabled !== "boolean") return c.json({ error: "enabled must be a boolean" }, 400);
    const scope = parseScope(body.scope) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    const names = [...new Set(items.map((item) => item.invocationName))];
    return c.json({
      diff: computeAgentStateDiff({
        target: { scope, scopeDir: scopeDir! }, agentNames: names, enabled: body.enabled,
        summary: `${body.enabled ? "Enable" : "Disable"} ${names.length} agents`,
      }),
      affectedCount: names.length,
    });
  });

  app.post("/api/agent-sources/:key/state/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) return c.json({ error: "missing diff in request body" }, 400);
    const scope = parseScope(c.req.query("scope") || undefined) ?? "user";
    const scopeDir = scope === "user" ? configRoot.path : projectDir;
    if (scope !== "user" && !scopeDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);
    const expectedPath = settingsPathForScope({ scope, scopeDir: scopeDir! });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this source" }, 400);
    }
    return c.json({ result: applyAgentStateDiff(body.diff) });
  });

  interface PluginOperationBody {
    action?: unknown;
    installScope?: unknown;
    installPath?: unknown;
    keepData?: unknown;
    fingerprint?: unknown;
  }

  interface PluginInstallBody {
    installScope?: unknown;
    fingerprint?: unknown;
  }

  interface PluginInstallPreview {
    action: "install";
    pluginId: string;
    displayName: string;
    description?: string;
    marketplace: string;
    marketplaceSource: string;
    marketplaceLastUpdated?: string;
    version?: string;
    category?: string;
    installScope: "user" | "project" | "local";
    projectPath?: string;
    fingerprint: string;
  }

  interface PluginOperationPreview {
    action: PluginOperationAction;
    pluginId: string;
    displayName: string;
    installScope: PluginOperationScope;
    installPath: string;
    projectPath?: string;
    version: string;
    shortCommit?: string;
    keepData: boolean;
    fingerprint: string;
    components: PluginComponentSummary;
    risks: string[];
    blockingDependents: string[];
    otherInstallCount: number;
    warnings: string[];
  }

  type PluginOperationResolution =
    | { preview: PluginOperationPreview }
    | { error: string; status: 400 | 404 | 409; code?: string; dependents?: string[] };

  function parsePluginOperationAction(value: unknown): PluginOperationAction | undefined {
    return value === "update" || value === "uninstall" ? value : undefined;
  }

  function parsePluginOperationScope(value: unknown): PluginOperationScope | undefined {
    return value === "user" || value === "project" || value === "local" || value === "managed"
      ? value
      : undefined;
  }

  function installFingerprint(
    pluginId: string,
    install: InstalledPluginRecord,
    action: PluginOperationAction,
  ): string {
    return JSON.stringify([
      pluginId,
      action,
      install.scope,
      install.installPath,
      install.version,
      install.lastUpdated ?? null,
      install.gitCommitSha ?? null,
      install.projectPath ?? null,
    ]);
  }

  function resolvePluginOperation(
    pluginId: string,
    projectDir: string | undefined,
    body: PluginOperationBody,
  ): PluginOperationResolution {
    const action = parsePluginOperationAction(body.action);
    const installScope = parsePluginOperationScope(body.installScope);
    const installPath = typeof body.installPath === "string" ? body.installPath : undefined;
    if (!action || !installScope || !installPath) {
      return { error: "action, installScope, and installPath are required", status: 400 };
    }
    if (action === "uninstall" && installScope === "managed") {
      return { error: "Managed plugins cannot be uninstalled from ccstack.", status: 400 };
    }
    if (projectDir) {
      if (installScope !== "project" && installScope !== "local") {
        return { error: "The selected project can only manage its project or local installs.", status: 400 };
      }
    } else if (installScope !== "user" && installScope !== "managed") {
      return { error: "Project and local plugin operations require a selected project.", status: 400 };
    }

    const installs = readInstalledPluginsFile(configRoot.path)?.plugins[pluginId] ?? [];
    const install = installs.find((record) =>
      record.scope === installScope &&
      record.installPath === installPath &&
      (installScope === "project" || installScope === "local"
        ? record.projectPath === projectDir
        : true),
    );
    if (!install) return { error: "That plugin installation no longer exists in this scope.", status: 404 };

    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const visible = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    const item = visible.find((candidate) => candidate.id === pluginId);
    if (!item || !item.installs.some((record) => record.installPath === install.installPath)) {
      return { error: "Plugin installation is outside the selected scope.", status: 404 };
    }

    const fullGraph = listPlugins({
      userDir: configRoot.path,
      projectDir,
      settingsSources,
      includeOtherScopes: !projectDir,
    });
    const graphItem = fullGraph.find((candidate) => candidate.id === pluginId);
    const graphById = new Map(fullGraph.map((candidate) => [candidate.id, candidate]));
    const blockingDependents = (graphItem?.reverseDependents ?? [])
      .filter((id) => graphById.get(id)?.installed)
      .sort();
    if (action === "uninstall" && blockingDependents.length > 0) {
      return {
        error: `${pluginId} is still required by installed plugins: ${blockingDependents.join(", ")}. Uninstall them first.`,
        status: 409,
        code: "reverse-dependency",
        dependents: blockingDependents,
      };
    }

    const keepData = body.keepData !== false;
    const warnings = action === "update"
      ? ["Claude Code does not offer an update preview; it may report that this version is already current."]
      : [
        "This removes every component provided by this installation from the selected scope.",
        keepData
          ? "Persistent plugin data will be kept."
          : "Persistent plugin data may be deleted if this is the final installation.",
      ];
    return {
      preview: {
        action,
        pluginId,
        displayName: item.displayName,
        installScope,
        installPath: install.installPath,
        projectPath: install.projectPath,
        version: install.version,
        shortCommit: install.gitCommitSha?.slice(0, 8),
        keepData,
        fingerprint: installFingerprint(pluginId, install, action),
        components: item.components,
        risks: item.risks,
        blockingDependents,
        otherInstallCount: installs.filter((record) => record.installPath !== install.installPath).length,
        warnings,
      },
    };
  }

  function resolvePluginInstall(
    pluginId: string,
    projectDir: string | undefined,
    body: PluginInstallBody,
  ): { preview: PluginInstallPreview } | { error: string; status: 400 | 404 | 409 } {
    const installScope = parsePluginOperationScope(body.installScope);
    if (projectDir) {
      if (installScope !== "project" && installScope !== "local") {
        return { error: "Choose project or local scope for the selected project.", status: 400 };
      }
    } else if (installScope !== "user") {
      return { error: "Global plugin installs must use user scope.", status: 400 };
    }

    const item = listCatalogPlugins(configRoot.path).find((candidate) => candidate.id === pluginId);
    if (!item) return { error: "Plugin is not present in a registered marketplace.", status: 404 };
    if (catalogItemInstalledInScope(item, installScope, projectDir)) {
      return { error: "This plugin is already installed in the selected scope.", status: 409 };
    }

    const fingerprint = JSON.stringify([
      "install",
      item.id,
      installScope,
      projectDir ?? null,
      item.marketplaceSource,
      item.marketplaceLastUpdated ?? null,
      item.version ?? null,
    ]);
    return {
      preview: {
        action: "install",
        pluginId: item.id,
        displayName: item.displayName,
        description: item.description,
        marketplace: item.marketplace,
        marketplaceSource: item.marketplaceSource,
        marketplaceLastUpdated: item.marketplaceLastUpdated,
        version: item.version,
        category: item.category,
        installScope,
        projectPath: projectDir,
        fingerprint,
      },
    };
  }

  function catalogItemInstalledInScope(
    item: CatalogPluginItem,
    scope: "user" | "project" | "local",
    projectDir: string | undefined,
  ): boolean {
    return item.installedScopes.some((install) =>
      install.scope === scope &&
      (scope === "project" || scope === "local" ? install.projectPath === projectDir : true),
    );
  }

  app.post("/api/plugin-catalog/:id/install/preview", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as PluginInstallBody;
    const resolution = resolvePluginInstall(
      c.req.param("id"),
      c.req.query("projectDir") || undefined,
      body,
    );
    if ("error" in resolution) {
      if (resolution.status === 404) return c.json(resolution, 404);
      if (resolution.status === 409) return c.json(resolution, 409);
      return c.json(resolution, 400);
    }
    return c.json(resolution.preview);
  });

  app.post("/api/plugin-catalog/:id/install/apply", async (c) => {
    if (pluginOperationInProgress) {
      return c.json({ error: "Another plugin operation is still running. Try again when it finishes." }, 409);
    }
    const pluginId = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as PluginInstallBody;
    const resolution = resolvePluginInstall(pluginId, projectDir, body);
    if ("error" in resolution) {
      if (resolution.status === 404) return c.json(resolution, 404);
      if (resolution.status === 409) return c.json(resolution, 409);
      return c.json(resolution, 400);
    }
    if (body.fingerprint !== resolution.preview.fingerprint) {
      return c.json({ error: "The marketplace catalog changed after confirmation opened. Review it again." }, 409);
    }

    pluginOperationInProgress = true;
    try {
      const result = await runPluginOperation({
        action: "install",
        pluginId,
        scope: resolution.preview.installScope,
        userDir: configRoot.path,
        projectDir,
      });
      if (result.exitCode !== 0) {
        return c.json({
          error: result.stderr || result.stdout || `Claude exited with status ${result.exitCode}.`,
          output: result.stdout,
        }, 502);
      }

      const installed = readInstalledPluginsFile(configRoot.path)?.plugins[pluginId] ?? [];
      const confirmed = installed.some((record) =>
        record.scope === resolution.preview.installScope &&
        (resolution.preview.installScope === "project" || resolution.preview.installScope === "local"
          ? record.projectPath === projectDir
          : true),
      );
      if (!confirmed) {
        return c.json({
          error: "Claude completed the install, but its install registry did not confirm the new plugin.",
          output: result.stdout,
        }, 502);
      }
      return c.json({ action: "install", pluginId, output: result.stdout });
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not run the Claude plugin install command.",
      }, 502);
    } finally {
      pluginOperationInProgress = false;
    }
  });

  app.post("/api/plugins/:id/operations/preview", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as PluginOperationBody;
    const resolution = resolvePluginOperation(
      c.req.param("id"),
      c.req.query("projectDir") || undefined,
      body,
    );
    if ("error" in resolution) {
      if (resolution.status === 404) return c.json(resolution, 404);
      if (resolution.status === 409) return c.json(resolution, 409);
      return c.json(resolution, 400);
    }
    return c.json(resolution.preview);
  });

  app.post("/api/plugins/:id/operations/apply", async (c) => {
    if (pluginOperationInProgress) {
      return c.json({ error: "Another plugin operation is still running. Try again when it finishes." }, 409);
    }
    const pluginId = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as PluginOperationBody;
    const resolution = resolvePluginOperation(pluginId, projectDir, body);
    if ("error" in resolution) {
      if (resolution.status === 404) return c.json(resolution, 404);
      if (resolution.status === 409) return c.json(resolution, 409);
      return c.json(resolution, 400);
    }
    if (body.fingerprint !== resolution.preview.fingerprint) {
      return c.json({ error: "This installation changed after the confirmation opened. Review it again." }, 409);
    }

    pluginOperationInProgress = true;
    try {
      const result = await runPluginOperation({
        action: resolution.preview.action,
        pluginId,
        scope: resolution.preview.installScope,
        userDir: configRoot.path,
        projectDir,
        keepData: resolution.preview.keepData,
      });
      if (result.exitCode !== 0) {
        return c.json({
          error: result.stderr || result.stdout || `Claude exited with status ${result.exitCode}.`,
          output: result.stdout,
        }, 502);
      }

      const currentInstalls = readInstalledPluginsFile(configRoot.path)?.plugins[pluginId] ?? [];
      const exactRecordRemains = currentInstalls.some(
        (record) => record.installPath === resolution.preview.installPath,
      );
      const scopedRecordRemains = currentInstalls.some((record) =>
        record.scope === resolution.preview.installScope &&
        (resolution.preview.installScope === "project" || resolution.preview.installScope === "local"
          ? record.projectPath === projectDir
          : true),
      );
      const confirmed = resolution.preview.action === "uninstall"
        ? !exactRecordRemains
        : scopedRecordRemains;
      if (!confirmed) {
        return c.json({
          error: `Claude completed the ${resolution.preview.action}, but its install registry did not confirm the change.`,
          output: result.stdout,
        }, 502);
      }
      return c.json({
        action: resolution.preview.action,
        pluginId,
        output: result.stdout,
        changed: resolution.preview.action === "uninstall" ||
          currentInstalls.some((record) =>
            record.scope === resolution.preview.installScope &&
            record.version !== resolution.preview.version,
          ),
      });
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : "Could not run the Claude plugin command.",
      }, 502);
    } finally {
      pluginOperationInProgress = false;
    }
  });

  app.post("/api/plugins/:id/enablement/diff", async (c) => {
    const pluginId = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as {
      enabled?: unknown;
      state?: unknown;
      scope?: string;
      cascade?: unknown;
    };
    const state = body.state === "enabled" || body.state === "disabled" || body.state === "inherit"
      ? body.state
      : typeof body.enabled === "boolean"
        ? body.enabled ? "enabled" : "disabled"
        : undefined;
    if (!state) return c.json({ error: "state must be enabled, disabled, or inherit" }, 400);
    const scope = parseScope(body.scope) ?? "user";
    if ((scope === "project" || scope === "local") && !projectDir) {
      return c.json({ error: `${scope} scope requires ?projectDir=` }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const visiblePlugins = listPlugins({ userDir: configRoot.path, projectDir, settingsSources });
    const plugin = visiblePlugins.find((item) => item.id === pluginId);
    if (!plugin || (state !== "inherit" && (!plugin.installed || !plugin.availableInProject))) {
      return c.json({ error: "plugin not found" }, 404);
    }

    let affectedPluginIds = [pluginId];
    const warnings: string[] = [];
    if (state === "disabled") {
      const pluginGraph = listPlugins({
        userDir: configRoot.path,
        projectDir,
        settingsSources,
        includeOtherScopes: true,
      });
      const closure = pluginDisableClosure(pluginGraph, pluginId);
      const dependents = closure.filter((id) => id !== pluginId);
      if (dependents.length > 0 && body.cascade !== true) {
        return c.json({
          error: `${pluginId} is still required by ${dependents.join(", ")}`,
          code: "reverse-dependency",
          dependents,
          closure,
        }, 409);
      }
      affectedPluginIds = body.cascade === true ? closure : [pluginId];
      if (dependents.length > 0) warnings.push(`Also disables ${dependents.join(", ")}.`);
    } else if (state === "enabled") {
      const pluginGraph = listPlugins({
        userDir: configRoot.path,
        projectDir,
        settingsSources,
        includeOtherScopes: true,
      });
      const closure = pluginEnableClosure(pluginGraph, pluginId);
      if (closure.missing.length > 0) {
        return c.json({
          error: `${pluginId} needs plugins that are not installed: ${closure.missing.join(", ")}`,
          code: "dependency-missing",
          missing: closure.missing,
        }, 409);
      }
      affectedPluginIds = closure.ordered;
      const dependencies = affectedPluginIds.filter((id) => id !== pluginId);
      if (dependencies.length > 0) {
        warnings.push(`Also writes an explicit enabled state for ${dependencies.join(", ")}.`);
      }
    }

    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const pluginSkills = listSkills({
      userDir: configRoot.path,
      projectDir,
      installedPlugins,
      settingsSources,
    }).filter(
      (item) =>
        item.source.kind === "plugin" &&
        affectedPluginIds.includes(item.source.pluginId) &&
        item.pluginControl?.kind !== "native",
    );
    const diff = computePluginEnablementDiff({
      target: {
        scope,
        scopeDir: scope === "user" ? configRoot.path : projectDir!,
      },
      pluginId,
      state,
      pluginIds: affectedPluginIds,
      shadowedSkillNames: pluginSkills.map((item) => item.invocationName),
    });
    return c.json({ diff, affectedPluginIds, warnings });
  });

  app.post("/api/plugins/:id/enablement/apply", async (c) => {
    const pluginId = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const scope = parseScope(c.req.query("scope")) ?? "user";
    if ((scope === "project" || scope === "local") && !projectDir) {
      return c.json({ error: `${scope} scope requires ?projectDir=` }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const expectedPath = settingsPathForScope({
      scope,
      scopeDir: scope === "user" ? configRoot.path : projectDir!,
    });
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path for this plugin" }, 400);
    }

    // Applying a hand-crafted settings diff must not bypass the dependency guard that protects
    // the dry-run route. Recompute effective state with the proposed file and reject any state
    // where an enabled plugin would be left depending on a disabled one.
    const currentSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const beforePlugins = listPlugins({
      userDir: configRoot.path,
      projectDir,
      settingsSources: currentSources,
      includeOtherScopes: true,
    });
    const proposedText = body.diff.files[0]?.after;
    const parseResult = proposedText === undefined ? { value: {}, errors: [] } : tolerantParseJSON(proposedText);
    if (parseResult.errors.length > 0) {
      return c.json({ error: "plugin diff does not contain valid JSON settings" }, 400);
    }
    const parsed = parseResult.value;
    if (parsed !== undefined && (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))) {
      return c.json({ error: "plugin diff does not contain a settings object" }, 400);
    }
    const sourceName = scope === "user" ? "userSettings" : scope === "project" ? "projectSettings" : "localSettings";
    const proposedSources = currentSources.filter((entry) => entry.source !== sourceName);
    proposedSources.push({ source: sourceName, value: (parsed ?? {}) as Record<string, unknown> });
    const afterPlugins = listPlugins({
      userDir: configRoot.path,
      projectDir,
      settingsSources: proposedSources,
      includeOtherScopes: true,
    });
    const beforeById = new Map(beforePlugins.map((item) => [item.id, item]));
    const afterById = new Map(afterPlugins.map((item) => [item.id, item]));
    for (const dependent of afterPlugins.filter((item) => item.effectiveEnabled)) {
      const broken = dependent.dependencies.filter((dependency) => !afterById.get(dependency)?.effectiveEnabled);
      const existingBroken = new Set(
        beforeById.get(dependent.id)?.effectiveEnabled
          ? dependent.dependencies.filter((dependency) => !beforeById.get(dependency)?.effectiveEnabled)
          : [],
      );
      const introduced = broken.filter((dependency) => !existingBroken.has(dependency));
      if (introduced.length > 0) {
        return c.json({
          error: `${dependent.id} would be left enabled with disabled dependencies: ${introduced.join(", ")}`,
          code: "reverse-dependency",
          dependents: [dependent.id],
        }, 409);
      }
    }

    const visibleBefore = listPlugins({ userDir: configRoot.path, projectDir, settingsSources: currentSources });
    const visibleAfter = listPlugins({ userDir: configRoot.path, projectDir, settingsSources: proposedSources });
    if (!visibleBefore.some((item) => item.id === pluginId) && !visibleAfter.some((item) => item.id === pluginId)) {
      return c.json({ error: "plugin not found" }, 404);
    }

    return c.json({ result: applySkillSourceControlDiff(body.diff) });
  });

  // ---- W4: skill CRUD + the whole-file editor save path ----
  //
  // Every route below shares the same discipline as W2's routes above: re-run listSkills() and
  // match against ITS OWN discovered surfaces rather than trusting a client-supplied path or
  // scope, and hard-reject plugin skills server-side (skills.md §8.3 — plugin-cache files are
  // derived state, never edited in place; "Adopt into truth repo" is the only honest path,
  // and it is not implemented as a write in this unit — it is a stub that explains, matching
  // the unit brief's "must not silently edit a cache file").
  //
  // Two-step dry-run/apply per R5, same shape as W2: POST .../diff computes and returns a Diff
  // WITHOUT touching disk; POST .../apply takes that same Diff back. Create/delete/rename all
  // additionally resolve `skillsDir` (the scope's OWN skills directory) server-side and pass it
  // into skill-crud.ts's isPathInsideSkillsDir guard — a client cannot reach outside that
  // directory no matter what name/id it supplies, including a `../../` traversal attempt.

  // realpathSync-or-fallback: a scope's skills/ directory may not exist yet (a brand-new
  // project, or a personal scope with no skills/ dir at all), so this must not throw for a
  // missing path — it falls back to the un-resolved join() in that case. Where the directory
  // DOES exist, resolving through realpathSync matters on macOS specifically: /var is a symlink
  // to /private/var, so a surface's realPath (already realpath-resolved by skills.ts) would
  // otherwise fail a plain string-prefix/relative() comparison against an un-resolved skillsDir
  // even though both point at the same directory — exactly the false-positive "outside scope"
  // refusal this must not produce.
  function realpathOrSelf(path: string): string {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  }

  function resolveSkillsDirForScope(scope: "user" | "project", projectDir: string | undefined): string | undefined {
    if (scope === "user") return realpathOrSelf(join(configRoot.path, "skills"));
    if (!projectDir) return undefined;
    return realpathOrSelf(join(projectDir, ".claude", "skills"));
  }

  function resolveCommandsDirForScope(scope: "user" | "project", projectDir: string | undefined): string | undefined {
    if (scope === "user") return realpathOrSelf(join(configRoot.path, "commands"));
    if (!projectDir) return undefined;
    return realpathOrSelf(join(projectDir, ".claude", "commands"));
  }

  function resolveAgentsDirForScope(scope: "user" | "project", projectDir: string | undefined): string | undefined {
    if (scope === "user") return realpathOrSelf(join(configRoot.path, "agents"));
    if (!projectDir) return undefined;
    return realpathOrSelf(join(projectDir, ".claude", "agents"));
  }

  function resolveWorkflowsDirForScope(scope: "user" | "project", projectDir: string | undefined): string | undefined {
    if (scope === "user") return realpathOrSelf(join(configRoot.path, "workflows"));
    if (!projectDir) return undefined;
    return realpathOrSelf(join(projectDir, ".claude", "workflows"));
  }

  function findSkillOrError(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | { item: SkillListItem; skillsDir: string } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const skills = listSkills({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = skills.find((s) => s.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginSkill) {
      // The hard safety rule: plugin skills are NEVER editable/renameable/deletable in place —
      // enforced here, not just a disabled button client-side (see the acceptance check "Plugin
      // skills cannot be edited in place — verify the attempt is refused server-side").
      return {
        error: {
          message:
            "Plugin skills live in the marketplace cache and are not editable in place. Adopt into the truth repo instead.",
          status: 400,
        },
      };
    }
    const skillsDir =
      match.source.kind === "personal"
        ? realpathOrSelf(join(configRoot.path, "skills"))
        : match.source.kind === "project"
          ? realpathOrSelf(join(projectDir ?? "", ".claude", "skills"))
          : undefined;
    if (!skillsDir) return { error: { message: "could not resolve scope for this skill", status: 400 } };
    return { item: match, skillsDir };
  }

  function findCommandOrError(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | { item: CommandListItem; commandsDir: string } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const commands = listCommands({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = commands.find((command) => command.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginCommand) {
      return {
        error: {
          message: "Plugin commands live in the marketplace cache and are not editable in place.",
          status: 400,
        },
      };
    }
    const commandsDir = match.source.kind === "personal"
      ? realpathOrSelf(join(configRoot.path, "commands"))
      : match.source.kind === "project"
        ? realpathOrSelf(join(projectDir ?? "", ".claude", "commands"))
        : undefined;
    if (!commandsDir) return { error: { message: "could not resolve scope for this command", status: 400 } };
    return { item: match, commandsDir };
  }

  function findAgentOrError(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | { item: AgentListItem; agentsDir: string } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const match = agents.find((agent) => agent.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginAgent) {
      return { error: { message: "Plugin agents live in the marketplace cache and are not editable in place.", status: 400 } };
    }
    const agentsDir = match.source.kind === "personal"
      ? realpathOrSelf(join(configRoot.path, "agents"))
      : match.source.kind === "project"
        ? realpathOrSelf(join(projectDir ?? "", ".claude", "agents"))
        : undefined;
    if (!agentsDir) return { error: { message: "could not resolve scope for this agent", status: 400 } };
    return { item: match, agentsDir };
  }

  function agentNameCollision(
    agents: AgentListItem[],
    sourceKind: "personal" | "project",
    name: string,
    exceptPath?: string,
  ): boolean {
    return agents.some((agent) =>
      agent.source.kind === sourceKind
      && agent.invocationName === name
      && agent.surface.path !== exceptPath);
  }

  function agentRuleReferenceWarnings(
    sources: ReturnType<typeof buildSettingsSources>,
    name: string,
  ) {
    const target = `Agent(${name})`;
    const labels = sources.filter((source) => {
      const permissions = source.value.permissions;
      if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) return false;
      return ["allow", "ask", "deny"].some((bucket) => {
        const rules = (permissions as Record<string, unknown>)[bucket];
        return Array.isArray(rules) && rules.includes(target);
      });
    }).map((source) => source.source);
    return labels.length
      ? [`Permission rule ${target} remains under ${labels.join(", ")} and must be reviewed separately.`]
      : [];
  }

  function agentMemoryExists(userDir: string, projectDir: string | undefined, name: string) {
    return [
      join(userDir, "agent-memory", name),
      ...(projectDir
        ? [
            join(projectDir, ".claude", "agent-memory", name),
            join(projectDir, ".claude", "agent-memory-local", name),
          ]
        : []),
    ].some(existsSync);
  }

  function findWorkflowOrError(
    id: string,
    projectDir: string | undefined,
  ): { error: { message: string; status: 404 | 400 } } | {
    item: WorkflowListItem;
    workflows: WorkflowListItem[];
    workflowsDir: string;
  } {
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const workflows = listWorkflows({ userDir: configRoot.path, projectDir, installedPlugins });
    const match = workflows.find((workflow) => workflow.surface.path === id);
    if (!match) return { error: { message: "not found", status: 404 } };
    if (match.isPluginWorkflow) {
      return {
        error: {
          message: "Plugin workflows live in the marketplace cache and are not editable in place.",
          status: 400,
        },
      };
    }
    const workflowsDir = match.source.kind === "personal"
      ? realpathOrSelf(join(configRoot.path, "workflows"))
      : match.source.kind === "project"
        ? realpathOrSelf(join(projectDir ?? "", ".claude", "workflows"))
        : undefined;
    if (!workflowsDir) return { error: { message: "could not resolve scope for this workflow", status: 400 } };
    return { item: match, workflows, workflowsDir };
  }

  function workflowNameCollision(
    workflows: WorkflowListItem[],
    sourceKind: "personal" | "project",
    name: string,
    excludingPath?: string,
  ): WorkflowListItem | undefined {
    return workflows.find((workflow) =>
      workflow.status === "loaded"
      && workflow.source.kind === sourceKind
      && workflow.meta.name === name
      && workflow.surface.path !== excludingPath
      && workflow.surface.realPath !== excludingPath
    );
  }

  app.post("/api/commands/:id/content/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findCommandOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { content?: string };
    if (typeof body.content !== "string") return c.json({ error: "content (string) is required" }, 400);
    try {
      return c.json({
        diff: computeContentEditDiff({
          skillsDir: resolved.commandsDir,
          skillMdPath: resolved.item.surface.realPath,
          after: body.content,
          summary: `Edit '/${resolved.item.invocationName}'`,
        }),
      });
    } catch (error) {
      if (error instanceof SkillScopeError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  app.post("/api/commands", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const scope = c.req.query("scope") === "project" ? "project" : "user";
    const commandsDir = resolveCommandsDirForScope(scope, projectDir);
    if (!commandsDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);

    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      description?: string;
      argumentHint?: string;
    };
    const name = body.name ?? "";
    const validation = validateCommandName(name);
    if (!validation.ok) return c.json({ error: validation.reason }, 400);
    if (commandExists(commandsDir, validation.segments)) {
      return c.json({ error: `A command named '/${name}' already exists in this scope.` }, 409);
    }

    const diff = computeCreateCommandDiff({
      commandsDir,
      name,
      segments: validation.segments,
      description: body.description?.trim() ?? "",
      argumentHint: body.argumentHint?.trim() ?? "",
    });
    return c.json({ diff, result: applyCreateCommandDiff(diff) });
  });

  app.post("/api/commands/:id/content/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findCommandOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const expectedPath = resolved.item.surface.realPath;
    if (!body.diff.files.every((file) => file.path === expectedPath)) {
      return c.json({ error: "diff targets an unexpected path" }, 400);
    }
    if (!isPathInsideSkillsDir(expectedPath, resolved.commandsDir)) {
      return c.json({ error: "target path is outside the allowed commands directory" }, 400);
    }
    return c.json({ result: applyContentEditDiff(body.diff) });
  });

  app.post("/api/commands/:id/delete/diff", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findCommandOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (!isPathInsideSkillsDir(resolved.item.surface.realPath, resolved.commandsDir)) {
      return c.json({ error: "target path is outside the allowed commands directory" }, 400);
    }
    return c.json({
      diff: computeFileDiff({
        path: resolved.item.surface.realPath,
        after: undefined,
        summary: `Delete '/${resolved.item.invocationName}'`,
      }),
    });
  });

  app.post("/api/commands/:id/delete/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findCommandOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const expectedPath = resolved.item.surface.realPath;
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path" }, 400);
    }
    if (!isPathInsideSkillsDir(expectedPath, resolved.commandsDir)) {
      return c.json({ error: "target path is outside the allowed commands directory" }, 400);
    }
    return c.json({ result: applyContentEditDiff(body.diff) });
  });

  app.post("/api/agents/create/diff", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const scope = c.req.query("scope") === "project" ? "project" : "user";
    const agentsDir = resolveAgentsDirForScope(scope, projectDir);
    if (!agentsDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);

    const body = (await c.req.json().catch(() => ({}))) as { name?: string; description?: string };
    const name = body.name ?? "";
    const description = body.description?.trim() ?? "";
    const nameValidation = validateAgentName(name);
    if (!nameValidation.ok) return c.json({ error: nameValidation.reason }, 400);
    if (!description) return c.json({ error: "Description is required." }, 400);
    if (agentFileExists(agentsDir, name)) {
      return c.json({ error: `An agent file named '${name}.md' already exists in this scope.` }, 409);
    }

    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    if (agentNameCollision(agents, scope === "user" ? "personal" : "project", name)) {
      return c.json({ error: `An agent named '${name}' already exists in this scope.` }, 409);
    }

    const diff = computeCreateAgentDiff({ agentsDir, name, description });
    const operation = { action: "create" as const, scope, name, description };
    return c.json({
      operation,
      filePath: diff.files[0]?.path ?? agentsDir,
      diff,
      fingerprint: JSON.stringify([operation, diff]),
    });
  });

  app.post("/api/agents/create/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as {
      operation?: { action?: string; scope?: string; name?: string; description?: string };
      diff?: Diff;
    };
    const operation = body.operation;
    if (operation?.action !== "create" || (operation.scope !== "user" && operation.scope !== "project")) {
      return c.json({ error: "A reviewed agent create operation is required." }, 400);
    }
    const name = operation.name ?? "";
    const description = operation.description?.trim() ?? "";
    const nameValidation = validateAgentName(name);
    if (!nameValidation.ok) return c.json({ error: nameValidation.reason }, 400);
    if (!description) return c.json({ error: "Description is required." }, 400);
    const agentsDir = resolveAgentsDirForScope(operation.scope, projectDir);
    if (!agentsDir) return c.json({ error: `scope "${operation.scope}" requires ?projectDir=` }, 400);
    if (!body.diff || body.diff.files.length !== 1) return c.json({ error: "missing reviewed diff" }, 400);
    const expectedPath = join(agentsDir, `${name}.md`);
    const file = body.diff.files[0];
    if (!file || file.path !== expectedPath || file.before !== undefined || typeof file.after !== "string") {
      return c.json({ error: "diff does not match the reviewed agent creation" }, 400);
    }
    let parsed;
    try {
      parsed = validateAgentContent(file.after);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Invalid agent document." }, 400);
    }
    if (parsed.name !== name || parsed.description?.trim() !== description) {
      return c.json({ error: "Agent frontmatter no longer matches the reviewed name and description." }, 400);
    }
    if (!isPathInsideAgentsDir(expectedPath, agentsDir)) {
      return c.json({ error: "target path is outside the selected agents directory" }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    if (agentNameCollision(agents, operation.scope === "user" ? "personal" : "project", name)) {
      return c.json({ error: `An agent named '${name}' already exists in this scope.` }, 409);
    }
    const result = applyAgentDiff(body.diff);
    if (result.status === "conflict") {
      return c.json({ error: "The agent file changed after review. Review the creation again." }, 409);
    }
    return c.json({ result });
  });

  app.post("/api/agents/:id/content/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { content?: string };
    if (typeof body.content !== "string") return c.json({ error: "content (string) is required" }, 400);
    try {
      return c.json({ diff: computeContentEditDiff({
        skillsDir: resolved.agentsDir,
        skillMdPath: resolved.item.surface.realPath,
        after: body.content,
        summary: `Edit agent '${resolved.item.invocationName}'`,
      }) });
    } catch (error) {
      if (error instanceof SkillScopeError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  app.post("/api/agents/:id/rename/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink) {
      return c.json({ error: "Symlinked agents are view-only." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { newName?: string };
    const newName = body.newName?.trim() ?? "";
    const validation = validateAgentName(newName);
    if (!validation.ok) return c.json({ error: validation.reason }, 400);
    const sourceKind = resolved.item.source.kind === "personal" ? "personal" : "project";
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    if (agentNameCollision(agents, sourceKind, newName, resolved.item.surface.path)) {
      return c.json({ error: `An agent named '${newName}' already exists in this scope.` }, 409);
    }
    try {
      const oldName = resolved.item.invocationName;
      const diff = computeRenameAgentDiff({
        agentsDir: resolved.agentsDir,
        agentPath: resolved.item.surface.realPath,
        oldName,
        newName,
      });
      const warnings = [
        ...agentRuleReferenceWarnings(settingsSources, oldName),
        ...(agentMemoryExists(configRoot.path, projectDir, oldName)
          ? ["Claude-owned agent memory keeps the old directory name and may appear orphaned after this rename."]
          : []),
        "Hooks, commands, CLI flags, and prose references are not rewritten automatically.",
      ];
      const operation = { action: "rename" as const, oldName, newName };
      return c.json({
        operation,
        filePath: resolved.item.surface.realPath,
        diff,
        warnings,
        fingerprint: JSON.stringify([operation, diff]),
      });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not prepare agent rename." }, 400);
    }
  });

  app.post("/api/agents/:id/rename/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink) {
      return c.json({ error: "Symlinked agents are view-only." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      operation?: { action?: string; oldName?: string; newName?: string };
      diff?: Diff;
    };
    const operation = body.operation;
    if (operation?.action !== "rename" || typeof operation.oldName !== "string"
      || typeof operation.newName !== "string" || !body.diff) {
      return c.json({ error: "A reviewed agent rename is required." }, 400);
    }
    if (resolved.item.invocationName !== operation.oldName) {
      return c.json({ error: "The agent identity changed after review." }, 409);
    }
    const validation = validateAgentName(operation.newName);
    if (!validation.ok) return c.json({ error: validation.reason }, 400);
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const agents = listAgents({ userDir: configRoot.path, projectDir, installedPlugins, settingsSources });
    const sourceKind = resolved.item.source.kind === "personal" ? "personal" : "project";
    if (agentNameCollision(agents, sourceKind, operation.newName, resolved.item.surface.path)) {
      return c.json({ error: `An agent named '${operation.newName}' already exists in this scope.` }, 409);
    }
    let expected: Diff;
    try {
      expected = computeRenameAgentDiff({
        agentsDir: resolved.agentsDir,
        agentPath: resolved.item.surface.realPath,
        oldName: operation.oldName,
        newName: operation.newName,
      });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not verify agent rename." }, 400);
    }
    if (JSON.stringify(expected.files) !== JSON.stringify(body.diff.files)) {
      return c.json({ error: "The rename diff no longer matches the reviewed change." }, 409);
    }
    const result = applyAgentDiff(body.diff);
    if (result.status === "conflict") {
      return c.json({ error: "The agent file changed after review. Review the rename again." }, 409);
    }
    return c.json({ result });
  });

  app.post("/api/agents/:id/content/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) return c.json({ error: "missing diff in request body" }, 400);
    const expectedPath = resolved.item.surface.realPath;
    if (body.diff.files.length !== 1 || body.diff.files.some((file) => file.path !== expectedPath)) {
      return c.json({ error: "diff targets an unexpected path" }, 400);
    }
    if (!isPathInsideSkillsDir(expectedPath, resolved.agentsDir)) {
      return c.json({ error: "target path is outside the allowed agents directory" }, 400);
    }
    return c.json({ result: applyContentEditDiff(body.diff) });
  });

  app.post("/api/agents/:id/delete/diff", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink) {
      return c.json({ error: "Symlinked agents are view-only so ccstack does not remove the link target." }, 400);
    }
    if (!isPathInsideAgentsDir(resolved.item.surface.realPath, resolved.agentsDir)) {
      return c.json({ error: "target path is outside the selected agents directory" }, 400);
    }
    return c.json({ diff: computeDeleteAgentDiff({
      agentsDir: resolved.agentsDir,
      agentPath: resolved.item.surface.realPath,
      invocationName: resolved.item.invocationName,
    }) });
  });

  app.post("/api/agents/:id/delete/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findAgentOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink) {
      return c.json({ error: "Symlinked agents are view-only." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || body.diff.files.length !== 1) return c.json({ error: "missing reviewed diff" }, 400);
    const file = body.diff.files[0];
    const expectedPath = resolved.item.surface.realPath;
    if (!file || file.path !== expectedPath || file.after !== undefined) {
      return c.json({ error: "diff targets an unexpected agent path" }, 400);
    }
    if (!isPathInsideAgentsDir(expectedPath, resolved.agentsDir)) {
      return c.json({ error: "target path is outside the selected agents directory" }, 400);
    }
    const result = applyAgentDiff(body.diff);
    if (result.status === "conflict") {
      return c.json({ error: "The agent file changed after review. Review the deletion again." }, 409);
    }
    return c.json({ result });
  });

  app.post("/api/workflows/create/diff", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const scope = c.req.query("scope") === "project" ? "project" : "user";
    const workflowsDir = resolveWorkflowsDirForScope(scope, projectDir);
    if (!workflowsDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);

    const body = (await c.req.json().catch(() => ({}))) as { name?: string; description?: string };
    const name = body.name ?? "";
    const description = body.description?.trim() ?? "";
    const nameValidation = validateWorkflowName(name);
    if (!nameValidation.ok) return c.json({ error: nameValidation.reason }, 400);
    if (!description) return c.json({ error: "Description is required." }, 400);
    if (workflowFileExists(workflowsDir, name)) {
      return c.json({ error: `A workflow file named '${name}.js' already exists in this scope.` }, 409);
    }

    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const workflows = listWorkflows({ userDir: configRoot.path, projectDir, installedPlugins });
    if (workflowNameCollision(workflows, scope === "user" ? "personal" : "project", name)) {
      return c.json({ error: `A workflow named '/${name}' already exists in this scope.` }, 409);
    }

    const diff = computeCreateWorkflowDiff({ workflowsDir, name, description });
    const operation = { action: "create" as const, scope, name, description };
    return c.json({
      operation,
      filePath: diff.files[0]?.path ?? workflowsDir,
      diff,
      fingerprint: JSON.stringify([operation, diff]),
    });
  });

  app.post("/api/workflows/create/apply", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const body = (await c.req.json().catch(() => ({}))) as {
      operation?: { action?: string; scope?: string; name?: string; description?: string };
      diff?: Diff;
    };
    const operation = body.operation;
    if (operation?.action !== "create" || (operation.scope !== "user" && operation.scope !== "project")) {
      return c.json({ error: "A reviewed workflow create operation is required." }, 400);
    }
    const name = operation.name ?? "";
    const description = operation.description?.trim() ?? "";
    const nameValidation = validateWorkflowName(name);
    if (!nameValidation.ok) return c.json({ error: nameValidation.reason }, 400);
    if (!description) return c.json({ error: "Description is required." }, 400);
    const workflowsDir = resolveWorkflowsDirForScope(operation.scope, projectDir);
    if (!workflowsDir) return c.json({ error: `scope "${operation.scope}" requires ?projectDir=` }, 400);
    if (!body.diff || body.diff.files.length !== 1) return c.json({ error: "missing reviewed diff" }, 400);
    const expectedPath = join(workflowsDir, `${name}.js`);
    const file = body.diff.files[0];
    if (!file || file.path !== expectedPath || file.before !== undefined || typeof file.after !== "string") {
      return c.json({ error: "diff does not match the reviewed workflow creation" }, 400);
    }
    let parsed;
    try {
      parsed = validateWorkflowContent(file.after);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Invalid workflow source." }, 400);
    }
    if (parsed.name !== name) return c.json({ error: "Workflow meta.name no longer matches the reviewed name." }, 400);
    if (!isPathInsideWorkflowsDir(expectedPath, workflowsDir)) {
      return c.json({ error: "target path is outside the selected workflows directory" }, 400);
    }
    const settingsSources = buildSettingsSources({ userDir: configRoot.path, projectDir });
    const installedPlugins = listEffectivelyEnabledPlugins(configRoot.path, settingsSources);
    const workflows = listWorkflows({ userDir: configRoot.path, projectDir, installedPlugins });
    if (workflowNameCollision(workflows, operation.scope === "user" ? "personal" : "project", name)) {
      return c.json({ error: `A workflow named '/${name}' already exists in this scope.` }, 409);
    }
    return c.json({ result: applyWorkflowDiff(body.diff) });
  });

  app.post("/api/workflows/:id/content/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findWorkflowOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink) {
      return c.json({ error: "Symlinked workflows are view-only so ccstack does not replace the link." }, 400);
    }
    if (resolved.item.status === "nested" || resolved.item.status === "near-miss") {
      return c.json({ error: "Only direct .js workflow files can be edited here." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { content?: string };
    if (typeof body.content !== "string") return c.json({ error: "content (string) is required" }, 400);
    let parsed;
    try {
      parsed = validateWorkflowContent(body.content);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Invalid workflow source." }, 400);
    }
    const sourceKind = resolved.item.source.kind === "personal" ? "personal" : "project";
    if (workflowNameCollision(resolved.workflows, sourceKind, parsed.name!, resolved.item.surface.path)) {
      return c.json({ error: `A workflow named '/${parsed.name}' already exists in this scope.` }, 409);
    }
    try {
      return c.json({ diff: computeEditWorkflowDiff({
        workflowsDir: resolved.workflowsDir,
        workflowPath: resolved.item.surface.realPath,
        content: body.content,
        invocationName: resolved.item.invocationName,
      }) });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Could not prepare workflow changes." }, 400);
    }
  });

  app.post("/api/workflows/:id/content/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findWorkflowOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (resolved.item.surface.isSymlink || resolved.item.status === "nested" || resolved.item.status === "near-miss") {
      return c.json({ error: "This workflow source is view-only." }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || body.diff.files.length !== 1) return c.json({ error: "missing reviewed diff" }, 400);
    const file = body.diff.files[0];
    const expectedPath = resolved.item.surface.realPath;
    if (!file || file.path !== expectedPath || typeof file.after !== "string") {
      return c.json({ error: "diff targets an unexpected workflow path" }, 400);
    }
    if (!isPathInsideWorkflowsDir(expectedPath, resolved.workflowsDir)) {
      return c.json({ error: "target path is outside the selected workflows directory" }, 400);
    }
    let parsed;
    try {
      parsed = validateWorkflowContent(file.after);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Invalid workflow source." }, 400);
    }
    const sourceKind = resolved.item.source.kind === "personal" ? "personal" : "project";
    if (workflowNameCollision(resolved.workflows, sourceKind, parsed.name!, expectedPath)) {
      return c.json({ error: `A workflow named '/${parsed.name}' already exists in this scope.` }, 409);
    }
    return c.json({ result: applyWorkflowDiff(body.diff) });
  });

  app.post("/api/workflows/:id/delete/diff", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findWorkflowOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    if (!isPathInsideWorkflowsDir(resolved.item.surface.realPath, resolved.workflowsDir)) {
      return c.json({ error: "target path is outside the selected workflows directory" }, 400);
    }
    return c.json({ diff: computeDeleteWorkflowDiff({
      workflowsDir: resolved.workflowsDir,
      workflowPath: resolved.item.surface.realPath,
      invocationName: resolved.item.invocationName,
    }) });
  });

  app.post("/api/workflows/:id/delete/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findWorkflowOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);
    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || body.diff.files.length !== 1) return c.json({ error: "missing reviewed diff" }, 400);
    const file = body.diff.files[0];
    const expectedPath = resolved.item.surface.realPath;
    if (!file || file.path !== expectedPath || file.after !== undefined) {
      return c.json({ error: "diff targets an unexpected workflow path" }, 400);
    }
    if (!isPathInsideWorkflowsDir(expectedPath, resolved.workflowsDir)) {
      return c.json({ error: "target path is outside the selected workflows directory" }, 400);
    }
    return c.json({ result: applyWorkflowDiff(body.diff) });
  });

  // ---- Content edit (editor save) ----

  app.post("/api/skills/:id/content/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { content?: string };
    if (typeof body.content !== "string") {
      return c.json({ error: "content (string) is required" }, 400);
    }

    try {
      const diff = computeContentEditDiff({
        skillsDir: resolved.skillsDir,
        skillMdPath: resolved.item.surface.realPath,
        after: body.content,
        summary: `Edit '${resolved.item.invocationName}'`,
      });
      return c.json({ diff });
    } catch (err) {
      if (err instanceof SkillScopeError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });

  app.post("/api/skills/:id/content/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    // Defense in depth, same pattern as W2's apply route: the diff's file path must be exactly
    // the skill's own realPath — never let a client-modified diff target an arbitrary path.
    const expectedPath = resolved.item.surface.realPath;
    if (!body.diff.files.every((f) => f.path === expectedPath)) {
      return c.json({ error: "diff targets an unexpected path" }, 400);
    }
    if (!isPathInsideSkillsDir(expectedPath, resolved.skillsDir)) {
      return c.json({ error: "target path is outside the allowed skills directory" }, 400);
    }

    const result = applyContentEditDiff(body.diff);
    return c.json({ result });
  });

  // ---- Create ----

  app.post("/api/skills", async (c) => {
    const projectDir = c.req.query("projectDir") || undefined;
    const scope = c.req.query("scope") === "project" ? "project" : "user";
    const skillsDir = resolveSkillsDirForScope(scope, projectDir);
    if (!skillsDir) return c.json({ error: `scope "${scope}" requires ?projectDir=` }, 400);

    const body = (await c.req.json().catch(() => ({}))) as { name?: string; description?: string };
    const name = body.name ?? "";
    const description = body.description ?? "";

    const validation = validateSkillName(name);
    if (!validation.ok) return c.json({ error: validation.reason }, 400);
    if (checkNameCollision(skillsDir, name)) {
      return c.json({ error: `A skill named '${name}' already exists in this scope.` }, 409);
    }

    const diff = computeCreateSkillDiff({ skillsDir, name, description });
    const result = applyCreateSkillDiff(diff);
    return c.json({ diff, result });
  });

  // ---- Delete ----

  app.post("/api/skills/:id/delete/diff", (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    try {
      const diff = computeDeleteSkillDiff({ skillsDir: resolved.skillsDir, name: resolved.item.invocationName });
      return c.json({ diff });
    } catch (err) {
      if (err instanceof SkillScopeError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });

  app.post("/api/skills/:id/delete/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const skillDir = dirname(resolved.item.surface.realPath);
    const allInsideScope = body.diff.files.every((f) => isPathInsideSkillsDir(f.path, resolved.skillsDir));
    if (!allInsideScope) {
      return c.json({ error: "diff targets a path outside the allowed skills directory" }, 400);
    }

    const result = applyDeleteSkillDiff(body.diff, skillDir, resolved.skillsDir);
    return c.json({ result });
  });

  // ---- Rename ----

  app.post("/api/skills/:id/rename/diff", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { newName?: string };
    const newName = body.newName ?? "";
    const validation = validateSkillName(newName);
    if (!validation.ok) return c.json({ error: validation.reason }, 400);
    if (checkNameCollision(resolved.skillsDir, newName)) {
      return c.json({ error: `A skill named '${newName}' already exists in this scope.` }, 409);
    }

    try {
      const plan = computeRenameSkillDiff({
        skillsDir: resolved.skillsDir,
        oldName: resolved.item.invocationName,
        newName,
      });
      // The rename-orphan warning (unit brief): does the scope's OWN settings.json currently
      // have a skillOverrides entry keyed by the OLD name? skillOverrides does not follow a
      // rename, so this would silently strand that override under a name nothing uses anymore.
      const scopeSettingsPath =
        resolved.item.source.kind === "personal"
          ? join(configRoot.path, "settings.json")
          : join(projectDir ?? "", ".claude", "settings.json");
      const wouldOrphanOverride = hasOrphanableOverride(scopeSettingsPath, resolved.item.invocationName);
      return c.json({ diff: plan.diff, frontmatterNameRewritten: plan.frontmatterNameRewritten, wouldOrphanOverride });
    } catch (err) {
      if (err instanceof SkillScopeError) return c.json({ error: err.message }, 400);
      throw err;
    }
  });

  app.post("/api/skills/:id/rename/apply", async (c) => {
    const id = c.req.param("id");
    const projectDir = c.req.query("projectDir") || undefined;
    const resolved = findSkillOrError(id, projectDir);
    if ("error" in resolved) return c.json({ error: resolved.error.message }, resolved.error.status);

    const body = (await c.req.json().catch(() => ({}))) as { diff?: Diff };
    if (!body.diff || !Array.isArray(body.diff.files)) {
      return c.json({ error: "missing diff in request body" }, 400);
    }
    const allInsideScope = body.diff.files.every((f) => {
      const p = f.path;
      return isPathInsideSkillsDir(p, resolved.skillsDir);
    });
    if (!allInsideScope) {
      return c.json({ error: "diff targets a path outside the allowed skills directory" }, 400);
    }

    const oldDir = dirname(resolved.item.surface.realPath);
    const result = applyRenameSkillDiff({
      diff: body.diff,
      hasFiles: body.diff.files.length > 0,
      frontmatterNameRewritten: false, // already applied server-side when computing the diff; not re-derived here
      oldDir,
      skillsDir: resolved.skillsDir,
    });
    return c.json({ result });
  });

  if (opts.serveWebAssets !== false && opts.webAssets) {
    const index = opts.webAssets.get("/index.html");
    if (!index) throw new Error("The production web bundle is missing /index.html.");

    app.get("*", (c) => {
      const path = c.req.path;
      if (path.startsWith("/api/")) return c.notFound();

      const asset = opts.webAssets!.get(path);
      if (asset) return webAssetResponse(path, asset);

      // Client-side routes receive the app shell. Requests that look like missing files
      // stay 404s so broken Vite asset references are visible instead of returning HTML.
      if (path === "/" || extname(path) === "") {
        return webAssetResponse("/index.html", index);
      }
      return c.notFound();
    });
  }

  return app;
}

function webAssetResponse(path: string, asset: Blob): Response {
  const headers = new Headers();
  if (asset.type) headers.set("Content-Type", asset.type);
  headers.set(
    "Cache-Control",
    path.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  );
  return new Response(asset, { headers });
}
