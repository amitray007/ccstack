import type {
  ApplyResult,
  Diff,
  EffectiveSkillOverride,
  SkillFrontmatterView,
  SkillOverrideState,
  SkillOverrideScope,
  SkillSource,
} from "./skills-api";

export type CommandSource = SkillSource;

export interface CommandSurface {
  tier: "EditableConfig";
  kind: "command";
  path: string;
  realPath: string;
  isSymlink: boolean;
  scope: "user" | "project" | "local" | "plugin" | "managed" | "added-dir";
  identity: string;
}

export interface CommandFrontmatterView extends SkillFrontmatterView {
  ignoredName: string | undefined;
}

export interface CommandListItem {
  surface: CommandSurface;
  invocationName: string;
  source: CommandSource;
  frontmatter: CommandFrontmatterView;
  override: EffectiveSkillOverride | undefined;
  isPluginCommand: boolean;
}

export type CreateCommandScope = "user" | "project";

export class CommandNameCollisionError extends Error {
  constructor(public readonly name: string) {
    super(`A command named '/${name}' already exists in this scope.`);
  }
}

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error ?? fallback;
}

export async function fetchCommands(opts: { projectDir?: string; view?: "project"; includePluginId?: string } = {}): Promise<CommandListItem[]> {
  const response = await fetch(withQuery("/api/commands", opts));
  if (!response.ok) throw new Error(await errorMessage(response, `Could not load commands (${response.status}).`));
  const body = (await response.json()) as { commands: CommandListItem[] };
  return body.commands;
}

export async function createCommand(
  input: { name: string; description: string; argumentHint: string },
  opts: { scope?: CreateCommandScope; projectDir?: string } = {},
): Promise<ApplyResult> {
  const response = await fetch(withQuery("/api/commands", opts), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    if (response.status === 409) throw new CommandNameCollisionError(input.name);
    throw new Error(await errorMessage(response, `Could not create command (${response.status}).`));
  }
  return ((await response.json()) as { result: ApplyResult }).result;
}

export async function fetchCommandContent(path: string, projectDir?: string): Promise<string> {
  const response = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/content`, { projectDir }));
  if (!response.ok) throw new Error(await errorMessage(response, `Could not load command (${response.status}).`));
  return ((await response.json()) as { content: string }).content;
}

export async function dryRunCommandContent(path: string, content: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/content/diff`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not check command changes (${response.status}).`));
  return ((await response.json()) as { diff: Diff }).diff;
}

export async function applyCommandContent(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/content/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not save command (${response.status}).`));
  return ((await response.json()) as { result: ApplyResult }).result;
}

export async function toggleCommandOverride(
  path: string,
  opts: { state?: SkillOverrideState; remove?: boolean; scope?: SkillOverrideScope; projectDir?: string },
): Promise<ApplyResult> {
  const dryRun = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/skill-override/diff`, {
    projectDir: opts.projectDir,
  }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(opts),
  });
  if (!dryRun.ok) throw new Error(await errorMessage(dryRun, `Could not check command state (${dryRun.status}).`));
  const { diff } = (await dryRun.json()) as { diff: Diff };
  const applied = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/skill-override/apply`, {
    scope: opts.scope,
    projectDir: opts.projectDir,
  }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!applied.ok) throw new Error(await errorMessage(applied, `Could not update command state (${applied.status}).`));
  return ((await applied.json()) as { result: ApplyResult }).result;
}

export async function dryRunCommandSourceState(
  sourceKey: string,
  enabled: boolean,
  opts: { scope?: SkillOverrideScope; projectDir?: string },
): Promise<{ diff: Diff; affectedCount: number }> {
  const response = await fetch(withQuery(`/api/command-sources/${encodeURIComponent(sourceKey)}/state/diff`, {
    projectDir: opts.projectDir,
  }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled, scope: opts.scope }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not check command group state (${response.status}).`));
  return (await response.json()) as { diff: Diff; affectedCount: number };
}

export async function applyCommandSourceState(
  sourceKey: string,
  diff: Diff,
  opts: { scope?: SkillOverrideScope; projectDir?: string },
): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/command-sources/${encodeURIComponent(sourceKey)}/state/apply`, {
    scope: opts.scope,
    projectDir: opts.projectDir,
  }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not update command group (${response.status}).`));
  return ((await response.json()) as { result: ApplyResult }).result;
}

export async function dryRunDeleteCommand(path: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/delete/diff`, { projectDir }), {
    method: "POST",
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not check command deletion (${response.status}).`));
  return ((await response.json()) as { diff: Diff }).diff;
}

export async function applyDeleteCommand(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/commands/${encodeURIComponent(path)}/delete/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not delete command (${response.status}).`));
  return ((await response.json()) as { result: ApplyResult }).result;
}

export type { SkillOverrideState };
