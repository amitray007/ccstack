import { useQuery } from "@tanstack/react-query";
import { useAppScope } from "../contexts/ScopeContext";
import { fetchThemeContent, fetchThemeKeys } from "../lib/theme-keys-api";

export function useThemeKeys() {
  const { scopeKey } = useAppScope();
  return useQuery({
    queryKey: ["theme-keys", scopeKey],
    queryFn: fetchThemeKeys,
  });
}
export function useThemeContent(id: string | null) {
  return useQuery({
    queryKey: ["theme-content", id],
    queryFn: () => fetchThemeContent(id!),
    enabled: Boolean(id),
  });
}
