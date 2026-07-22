import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchAgentContent } from "../lib/agents-api";

export function useAgentContent(path: string | null) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["agent-content", projectDir ?? null, path],
    queryFn: () => fetchAgentContent(path!, projectDir),
    enabled: path !== null,
  });
}
