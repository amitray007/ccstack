import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchWorktrees } from "../lib/worktrees-api";

export function useWorktrees() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["worktrees", scopeKey],
    queryFn: () => fetchWorktrees(scope.kind, projectDir),
  });
}
