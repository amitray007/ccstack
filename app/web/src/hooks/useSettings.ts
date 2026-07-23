import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchSettings } from "../lib/settings-api";

export function useSettings() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["settings", scopeKey],
    queryFn: () => fetchSettings(scope.kind, projectDir),
  });
}
