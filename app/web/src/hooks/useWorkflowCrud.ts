import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import {
  applyCreateWorkflow,
  applyDeleteWorkflow,
  dryRunDeleteWorkflow,
  previewCreateWorkflow,
  type WorkflowCreatePreview,
} from "../lib/workflows-api";

export function useCreateWorkflow() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const preview = useCallback(
    (input: { name: string; description: string }) =>
      previewCreateWorkflow(input, { scope: scope.kind, projectDir }),
    [projectDir, scope.kind],
  );
  const apply = useCallback(async (review: WorkflowCreatePreview) => {
    const result = await applyCreateWorkflow(review, projectDir);
    await queryClient.invalidateQueries({ queryKey: ["workflows"] });
    return result;
  }, [projectDir, queryClient]);

  return { preview, apply };
}

export function useDeleteWorkflow() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const preview = useCallback(
    (surfacePath: string) => dryRunDeleteWorkflow(surfacePath, projectDir),
    [projectDir],
  );
  const apply = useCallback(async (surfacePath: string, diff: Awaited<ReturnType<typeof dryRunDeleteWorkflow>>) => {
    const result = await applyDeleteWorkflow(surfacePath, diff, projectDir);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workflows"] }),
      queryClient.invalidateQueries({ queryKey: ["workflow-content"] }),
    ]);
    return result;
  }, [projectDir, queryClient]);

  return { preview, apply };
}
