import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchAgents } from "../lib/agents-api";

export function agentsQueryKey(scope: ActiveScope, includePluginId?: string) {
  return ["agents", scope.kind, scopeProjectDir(scope) ?? null, includePluginId ?? null] as const;
}
export function useAgents(includePluginId?: string) {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: agentsQueryKey(scope, includePluginId),
    queryFn: () => fetchAgents({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
      includePluginId,
    }),
  });
}
