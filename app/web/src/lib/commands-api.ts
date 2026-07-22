import type {
  ApplyResult,
  Diff,
  EffectiveSkillOverride,
  SkillFrontmatterView,
  SkillOverrideState,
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

export async function fetchCommands(opts: { projectDir?: string; view?: "project" } = {}): Promise<CommandListItem[]> {
  const response = await fetch(withQuery("/api/commands", opts));
  if (!response.ok) throw new Error(await errorMessage(response, `Could not load commands (${response.status}).`));
  const body = (await response.json()) as { commands: CommandListItem[] };
  return body.commands;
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

export type { SkillOverrideState };
