import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchMarketplaces } from "../lib/marketplaces-api";

export function useMarketplaces() {
  const { scope, scopeKey } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["marketplaces", scopeKey],
    queryFn: () => fetchMarketplaces(scope.kind, projectDir),
  });
}
