import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchMonitors } from "../lib/monitors-api";

export function monitorsQueryKey(scope: ActiveScope) {
  return ["monitors", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useMonitors() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: monitorsQueryKey(scope),
    queryFn: () => fetchMonitors({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
    }),
  });
}
