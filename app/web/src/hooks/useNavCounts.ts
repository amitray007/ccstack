import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchNavCounts } from "../lib/nav-counts-api";

export function useNavCounts() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["nav-counts", scope.kind, projectDir ?? null],
    queryFn: () => fetchNavCounts({
      projectDir,
      view: scope.kind === "project" ? "project" : "user",
    }),
    select: (response) => response.counts,
  });
}
