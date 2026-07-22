import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchWorkflows } from "../lib/workflows-api";

export function workflowsQueryKey(scope: ActiveScope) {
  return ["workflows", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useWorkflows() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: workflowsQueryKey(scope),
    queryFn: () => fetchWorkflows({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
    }),
  });
}
