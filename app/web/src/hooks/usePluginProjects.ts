import { useQuery } from "@tanstack/react-query";
import { fetchPluginProjects } from "../lib/plugins-api";

export function usePluginProjects() {
  return useQuery({
    queryKey: ["plugin-projects"],
    queryFn: fetchPluginProjects,
    staleTime: 30_000,
  });
}
