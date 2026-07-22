import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchPlugins } from "../lib/plugins-api";

export function pluginsQueryKey(scope: ActiveScope) {
  return ["plugins", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function usePlugins() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: pluginsQueryKey(scope),
    queryFn: () => fetchPlugins({ projectDir: scopeProjectDir(scope) }),
  });
}
