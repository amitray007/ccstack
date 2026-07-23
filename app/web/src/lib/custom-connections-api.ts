export type CustomConnectionKind = "monitor" | "channel";
export type CustomConnectionScope = "user" | "project" | "local";

export interface CustomMonitorDefinition {
  name: string;
  command: string;
  description: string;
  when: "always" | `on-skill-invoke:${string}`;
}

export interface CustomChannelDefinition {
  name: string;
  displayName: string;
  transport: "stdio" | "http";
  command?: string;
  args: string[];
  url?: string;
}

export interface CustomConnectionOperation {
  kind: CustomConnectionKind;
  mode: "create" | "update";
  scope: CustomConnectionScope;
  projectDir?: string;
  marketplaceName?: string;
  pluginName?: string;
  definition: CustomMonitorDefinition | CustomChannelDefinition;
}

export interface CustomConnectionPreview {
  operation: CustomConnectionOperation & { marketplaceName: string; pluginName: string };
  pluginId: string;
  sourceRoot: string;
  pluginRoot: string;
  diff: {
    summary: string;
    files: Array<{ path: string; before?: string; after?: string }>;
  };
  fingerprint: string;
  commands: string[][];
  warnings: string[];
}

export async function previewCustomConnection(
  operation: CustomConnectionOperation,
): Promise<CustomConnectionPreview> {
  const response = await fetch("/api/connections/custom/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation }),
  });
  if (!response.ok) throw await connectionError(response, "Could not prepare this connection.");
  return await response.json() as CustomConnectionPreview;
}

export async function applyCustomConnection(
  preview: CustomConnectionPreview,
): Promise<{ pluginId: string; sourceRoot: string; output: string; effect: "new-session" }> {
  const response = await fetch("/api/connections/custom/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: preview.operation,
      fingerprint: preview.fingerprint,
    }),
  });
  if (!response.ok) throw await connectionError(response, "Could not apply this connection.");
  return await response.json() as {
    pluginId: string;
    sourceRoot: string;
    output: string;
    effect: "new-session";
  };
}

async function connectionError(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return new Error(body.error || fallback);
}
