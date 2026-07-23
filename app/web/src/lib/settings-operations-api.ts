export interface SettingsMutationPreview<Operation> {
  operation: Operation;
  filePath: string;
  diff: {
    summary: string;
    files: Array<{ path: string; before?: string; after?: string }>;
  };
  fingerprint: string;
}

export async function previewSettingsOperation<Operation>(
  endpoint: string,
  operation: Operation,
  projectDir?: string,
): Promise<SettingsMutationPreview<Operation>> {
  const response = await fetch(withProject(endpoint, projectDir), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(operation),
  });
  if (!response.ok) throw await settingsError(response, "Could not prepare this change.");
  return await response.json() as SettingsMutationPreview<Operation>;
}

export async function applySettingsOperation<Operation>(
  endpoint: string,
  preview: SettingsMutationPreview<Operation>,
  projectDir?: string,
): Promise<{ status: "applied" | "no-op"; changedFiles?: string[] }> {
  const response = await fetch(withProject(endpoint, projectDir), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: preview.operation,
      fingerprint: preview.fingerprint,
    }),
  });
  if (!response.ok) throw await settingsError(response, "Could not apply this change.");
  return await response.json() as { status: "applied" | "no-op"; changedFiles?: string[] };
}

function withProject(path: string, projectDir?: string) {
  if (!projectDir) return path;
  const params = new URLSearchParams({ projectDir });
  return `${path}${path.includes("?") ? "&" : "?"}${params.toString()}`;
}

async function settingsError(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return new Error(body.error || fallback);
}
