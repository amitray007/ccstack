import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchMcpInventory } from "../lib/mcp-api";

export function mcpQueryKey(scope: ActiveScope) {
  return ["mcp", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useMcp() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: mcpQueryKey(scope),
    queryFn: () => fetchMcpInventory({ projectDir: scopeProjectDir(scope), view: scope.kind === "project" ? "project" : undefined }),
  });
}
