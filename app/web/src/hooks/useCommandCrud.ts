import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { applyDeleteCommand, dryRunDeleteCommand } from "../lib/commands-api";

export function useDeleteCommand() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const dryRun = useCallback(
    (surfacePath: string) => dryRunDeleteCommand(surfacePath, projectDir),
    [projectDir],
  );
  const apply = useCallback(async (surfacePath: string, diff: Awaited<ReturnType<typeof dryRunDeleteCommand>>) => {
    const result = await applyDeleteCommand(surfacePath, diff, projectDir);
    await queryClient.invalidateQueries({ queryKey: ["commands"] });
    return result;
  }, [projectDir, queryClient]);

  return { dryRun, apply };
}
