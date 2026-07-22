import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchAgents } from "../lib/agents-api";

export function agentsQueryKey(scope: ActiveScope) {
  return ["agents", scope.kind, scopeProjectDir(scope) ?? null] as const;
}
export function useAgents() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: agentsQueryKey(scope),
    queryFn: () => fetchAgents({ projectDir: scopeProjectDir(scope), view: scope.kind === "project" ? "project" : undefined }),
  });
}
