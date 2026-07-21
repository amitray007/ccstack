import { useQuery } from "@tanstack/react-query";
import { fetchSkillContent } from "../lib/skills-api";

/** Content peek (item 2 of the unit brief / design-guidelines.md's panel anatomy §5) — a
 * read-only preview of the skill's file body, backed by GET /api/skills/:id/content. Enabled
 * only while a surfacePath is set, so switching between rows doesn't keep old requests alive
 * pointlessly (TanStack Query still caches per-key, so re-opening a previously-viewed skill is
 * instant). */
export function useSkillContent(surfacePath: string | null) {
  return useQuery({
    queryKey: ["skill-content", surfacePath],
    queryFn: () => fetchSkillContent(surfacePath!),
    enabled: surfacePath !== null,
  });
}
