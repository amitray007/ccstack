import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchCommandContent } from "../lib/commands-api";

export function useCommandContent(surfacePath: string | null) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["command-content", projectDir ?? null, surfacePath],
    queryFn: () => fetchCommandContent(surfacePath!, projectDir),
    enabled: surfacePath !== null,
  });
}
