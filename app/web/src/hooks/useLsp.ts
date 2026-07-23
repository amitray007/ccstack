import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope, type ActiveScope } from "../contexts/ScopeContext";
import { fetchLspInventory } from "../lib/lsp-api";

export function lspQueryKey(scope: ActiveScope) {
  return ["lsp", scope.kind, scopeProjectDir(scope) ?? null] as const;
}

export function useLsp() {
  const { scope } = useAppScope();
  return useQuery({
    queryKey: lspQueryKey(scope),
    queryFn: () => fetchLspInventory({
      projectDir: scopeProjectDir(scope),
      view: scope.kind === "project" ? "project" : undefined,
    }),
  });
}
