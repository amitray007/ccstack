import { useQuery } from "@tanstack/react-query";
import { fetchCommands } from "../lib/commands-api";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";

export function commandsQueryKey(scope: ActiveScope, includePluginId?: string) {
  return ["commands", scope.kind, scopeProjectDir(scope) ?? null, includePluginId ?? null] as const;
}

export function useCommands(includePluginId?: string) {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: commandsQueryKey(scope, includePluginId),
    queryFn: () => fetchCommands({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
      includePluginId,
    }),
  });
}
