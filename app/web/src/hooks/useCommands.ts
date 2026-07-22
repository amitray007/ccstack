import { useQuery } from "@tanstack/react-query";
import { fetchCommands } from "../lib/commands-api";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";

export function commandsQueryKey(scope: ActiveScope) {
  return ["commands", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useCommands() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: commandsQueryKey(scope),
    queryFn: () => fetchCommands({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
    }),
  });
}
