import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchHooks } from "../lib/hooks-api";

export function useHooks() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["hooks", scopeKey],
    queryFn: () => fetchHooks(scope.kind, projectDir),
  });
}
