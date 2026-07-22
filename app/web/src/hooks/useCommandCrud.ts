import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import {
  applyDeleteCommand,
  CommandNameCollisionError,
  createCommand,
  dryRunDeleteCommand,
  type CreateCommandScope,
} from "../lib/commands-api";

export function useCreateCommand() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(async (
    input: { name: string; description: string; argumentHint: string },
    opts: { scope?: CreateCommandScope; projectDir?: string } = { scope: scope.kind, projectDir },
  ) => {
    setPending(true);
    setError(null);
    try {
      const result = await createCommand(input, opts);
      await queryClient.invalidateQueries({ queryKey: ["commands"] });
      return result;
    } catch (cause) {
      const message = cause instanceof CommandNameCollisionError
        ? cause.message
        : cause instanceof Error ? cause.message : "Could not create command.";
      setError(message);
      throw cause;
    } finally {
      setPending(false);
    }
  }, [projectDir, queryClient, scope.kind]);

  return { create, pending, error, clearError: () => setError(null) };
}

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
