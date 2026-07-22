import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchWorkflowContent } from "../lib/workflows-api";

export function useWorkflowContent(path: string | null) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["workflow-content", projectDir ?? null, path],
    queryFn: () => fetchWorkflowContent(path!, projectDir),
    enabled: path !== null,
  });
}
