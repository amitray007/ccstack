import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchPluginOwnedCopies } from "../lib/plugin-owned-copies-api";

export function pluginOwnedCopiesQueryKey(
  scope: "user" | "project",
  projectDir?: string,
) {
  return ["plugin-owned-copies", scope, projectDir ?? null] as const;
}

export function usePluginOwnedCopies() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: pluginOwnedCopiesQueryKey(scope.kind, projectDir),
    queryFn: () => fetchPluginOwnedCopies({
      projectDir,
      view: scope.kind,
    }),
  });
}
