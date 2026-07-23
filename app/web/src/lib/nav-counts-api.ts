export interface NavCountsResponse {
  counts: Record<string, number>;
  unavailable: string[];
}

export async function fetchNavCounts(options: {
  projectDir?: string;
  view: "user" | "project";
}): Promise<NavCountsResponse> {
  const query = new URLSearchParams({ view: options.view });
  if (options.projectDir) query.set("projectDir", options.projectDir);
  const response = await fetch(`/api/nav-counts?${query.toString()}`);
  if (!response.ok) throw new Error(`GET /api/nav-counts failed: ${response.status}`);
  return await response.json() as NavCountsResponse;
}
