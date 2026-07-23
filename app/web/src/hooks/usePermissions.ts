import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchPermissions } from "../lib/permissions-api";

export function usePermissions() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["permissions", scopeKey],
    queryFn: () => fetchPermissions(scope.kind, projectDir),
  });
}
