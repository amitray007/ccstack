import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import {
  applyCreateAgent,
  applyDeleteAgent,
  applyRenameAgent,
  dryRunDeleteAgent,
  previewCreateAgent,
  previewRenameAgent,
  type AgentCreatePreview,
} from "../lib/agents-api";

export function useCreateAgent() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const preview = useCallback(
    (input: { name: string; description: string }) =>
      previewCreateAgent(input, { scope: scope.kind, projectDir }),
    [projectDir, scope.kind],
  );
  const apply = useCallback(async (review: AgentCreatePreview) => {
    const result = await applyCreateAgent(review, projectDir);
    await queryClient.invalidateQueries({ queryKey: ["agents"] });
    return result;
  }, [projectDir, queryClient]);

  return { preview, apply };
}

export function useDeleteAgent() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const preview = useCallback(
    (surfacePath: string) => dryRunDeleteAgent(surfacePath, projectDir),
    [projectDir],
  );
  const apply = useCallback(async (surfacePath: string, diff: Awaited<ReturnType<typeof dryRunDeleteAgent>>) => {
    const result = await applyDeleteAgent(surfacePath, diff, projectDir);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agents"] }),
      queryClient.invalidateQueries({ queryKey: ["agent-content"] }),
    ]);
    return result;
  }, [projectDir, queryClient]);

  return { preview, apply };
}

export function useRenameAgent() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const preview = useCallback(
    (surfacePath: string, newName: string) => previewRenameAgent(surfacePath, newName, projectDir),
    [projectDir],
  );
  const apply = useCallback(async (
    surfacePath: string,
    review: Awaited<ReturnType<typeof previewRenameAgent>>,
  ) => {
    const result = await applyRenameAgent(surfacePath, review, projectDir);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["agents"] }),
      queryClient.invalidateQueries({ queryKey: ["agent-content"] }),
      queryClient.invalidateQueries({ queryKey: ["agent-memory"] }),
    ]);
    return result;
  }, [projectDir, queryClient]);

  return { preview, apply };
}
