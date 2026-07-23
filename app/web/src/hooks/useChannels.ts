import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchChannels } from "../lib/channels-api";

export function channelsQueryKey(scope: ActiveScope) {
  return ["channels", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useChannels() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: channelsQueryKey(scope),
    queryFn: () => fetchChannels({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
    }),
  });
}
