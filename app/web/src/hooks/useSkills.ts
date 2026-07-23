import { useQuery } from "@tanstack/react-query";
import { fetchSkills } from "../lib/skills-api";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";

export function skillsQueryKey(scope: ActiveScope, includePluginId?: string) {
  return ["skills", scope.kind, scopeProjectDir(scope) ?? null, includePluginId ?? null] as const;
}

/** TanStack Query hook for the Skills screen (D8: TanStack Query is the pinned data layer). */
export function useSkills(includePluginId?: string) {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: skillsQueryKey(scope, includePluginId),
    queryFn: () => fetchSkills({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
      includePluginId,
    }),
  });
}
