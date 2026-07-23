import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchOutputStyleContent, fetchOutputStyles } from "../lib/output-styles-api";

export function useOutputStyles() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["output-styles", scopeKey],
    queryFn: () => fetchOutputStyles(scope.kind, projectDir),
  });
}
export function useOutputStyleContent(id: string | null) {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["output-style-content", scopeKey, id],
    queryFn: () => fetchOutputStyleContent(id!, scope.kind, projectDir),
    enabled: Boolean(id),
  });
}
