import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchModel } from "../lib/model-api";

export function useModel() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["model", scopeKey],
    queryFn: () => fetchModel(scope.kind, projectDir),
  });
}
