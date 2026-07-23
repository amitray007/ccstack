import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchAgentMemory, fetchAgentMemoryContent } from "../lib/agent-memory-api";

export function useAgentMemory() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["agent-memory", scopeKey],
    queryFn: () => fetchAgentMemory(scope.kind, projectDir),
  });
}

export function useAgentMemoryContent(id: string | null) {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["agent-memory-content", scopeKey, id],
    queryFn: () => fetchAgentMemoryContent(id!, scope.kind, projectDir),
    enabled: Boolean(id),
  });
}
