import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";
import { parseAgentFrontmatter, type AgentFrontmatterView } from "./agents";
import { rewriteFrontmatterName } from "./skill-crud";

export type AgentMutationScope = "user" | "project";

export function validateAgentName(name: string): { ok: true } | { ok: false; reason: string } {
  if (name.length === 0) return { ok: false, reason: "Name cannot be empty." };
  if (name.trim() !== name) return { ok: false, reason: "Name cannot have leading or trailing whitespace." };
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    return {
      ok: false,
      reason: "Use lowercase letters, numbers, and hyphens, starting with a letter.",
    };
  }
  return { ok: true };
}

export function agentPath(agentsDir: string, name: string): string {
  return join(agentsDir, `${name}.md`);
}

export function agentFileExists(agentsDir: string, name: string): boolean {
  return existsSync(agentPath(agentsDir, name));
}

export function isPathInsideAgentsDir(candidate: string, agentsDir: string): boolean {
  const rel = relative(resolve(agentsDir), resolve(candidate));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

export function validateAgentContent(content: string): AgentFrontmatterView {
  const frontmatter = parseAgentFrontmatter(content);
  if (!frontmatter.hasFrontmatter) {
    throw new Error("Agent files require valid YAML frontmatter.");
  }
  if (!frontmatter.name) throw new Error("Agent frontmatter requires a name.");
  const nameValidation = validateAgentName(frontmatter.name);
  if (!nameValidation.ok) throw new Error(nameValidation.reason);
  if (!frontmatter.description?.trim()) {
    throw new Error("Agent frontmatter requires a description.");
  }
  return frontmatter;
}

function scaffoldAgent(name: string, description: string): string {
  return `---
name: ${name}
description: ${JSON.stringify(description)}
model: inherit
---

# ${name}

Describe this agent's role, working method, and expected output.
`;
}

export function computeCreateAgentDiff(input: {
  agentsDir: string;
  name: string;
  description: string;
}): Diff {
  const content = scaffoldAgent(input.name, input.description);
  validateAgentContent(content);
  return computeFileDiff({
    path: agentPath(input.agentsDir, input.name),
    after: content,
    summary: `Create agent '${input.name}'`,
  });
}

export function computeDeleteAgentDiff(input: {
  agentsDir: string;
  agentPath: string;
  invocationName: string;
}): Diff {
  if (!isPathInsideAgentsDir(input.agentPath, input.agentsDir)) {
    throw new Error("Agent path is outside the selected agents directory.");
  }
  return computeFileDiff({
    path: input.agentPath,
    after: undefined,
    summary: `Delete agent '${input.invocationName}'`,
  });
}

export function computeRenameAgentDiff(input: {
  agentsDir: string;
  agentPath: string;
  oldName: string;
  newName: string;
}): Diff {
  if (!isPathInsideAgentsDir(input.agentPath, input.agentsDir)) {
    throw new Error("Agent path is outside the selected agents directory.");
  }
  const validation = validateAgentName(input.newName);
  if (!validation.ok) throw new Error(validation.reason);
  const before = readFileSync(input.agentPath, "utf8");
  const current = validateAgentContent(before);
  if (current.name !== input.oldName) {
    throw new Error("The agent identity changed before rename review.");
  }
  const rewritten = rewriteFrontmatterName(before, input.newName);
  if (!rewritten.rewritten) throw new Error("Agent frontmatter has no writable top-level name.");
  const next = validateAgentContent(rewritten.text);
  if (next.name !== input.newName) throw new Error("The renamed agent frontmatter is invalid.");
  return computeFileDiff({
    path: input.agentPath,
    after: rewritten.text,
    summary: `Rename agent '${input.oldName}' to '${input.newName}'`,
  });
}

export function applyAgentDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}
