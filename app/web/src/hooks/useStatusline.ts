import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchStatusline } from "../lib/statusline-api";

export function useStatusline() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["statusline", scopeKey],
    queryFn: () => fetchStatusline(scope.kind, projectDir),
  });
}
