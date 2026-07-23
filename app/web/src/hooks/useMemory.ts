import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchEffectiveMemory, fetchMemory, fetchMemoryContent } from "../lib/memory-api";

export function useMemory() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["memory", scopeKey],
    queryFn: () => fetchMemory(scope.kind, projectDir),
  });
}
export function useMemoryContent(id: string | null) {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["memory-content", scopeKey, id],
    queryFn: () => fetchMemoryContent(id!, scope.kind, projectDir),
    enabled: Boolean(id),
  });
}
export function useEffectiveMemory(directory: string, enabled: boolean) {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["effective-memory", scopeKey, directory],
    queryFn: () => fetchEffectiveMemory(scope.kind, projectDir, directory),
    enabled,
    retry: false,
  });
}
