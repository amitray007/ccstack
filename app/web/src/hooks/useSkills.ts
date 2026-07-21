import { useQuery } from "@tanstack/react-query";
import { fetchSkills } from "../lib/skills-api";

/** TanStack Query hook for the Skills screen (D8: TanStack Query is the pinned data layer). */
export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: fetchSkills,
  });
}
