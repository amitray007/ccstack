import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  createSkill,
  dryRunDeleteSkill,
  applyDeleteSkill,
  dryRunRenameSkill,
  applyRenameSkill,
  SkillNameCollisionError,
  type CreateSkillScope,
} from "../lib/skills-api";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";

/**
 * W4 — skill CRUD write hooks (create / delete / rename). Every write here goes through the
 * dry-run/apply API surface in skills-api.ts (R5), and every success invalidates the ["skills"]
 * query so the list/scanner-derived view reflects the change immediately rather than the UI
 * showing a stale row for a skill that no longer exists (delete/rename) or missing a newly
 * created one until an unrelated refetch happens to fire.
 */
export function useCreateSkill() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(
    async (
      name: string,
      description: string,
      opts: { scope?: CreateSkillScope; projectDir?: string } = {
        scope: scope.kind,
        projectDir,
      },
    ) => {
      setPending(true);
      setError(null);
      try {
        const result = await createSkill(name, description, opts);
        await queryClient.invalidateQueries({ queryKey: ["skills"] });
        return result;
      } catch (err) {
        const message =
          err instanceof SkillNameCollisionError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Create failed.";
        setError(message);
        throw err;
      } finally {
        setPending(false);
      }
    },
    [projectDir, queryClient, scope.kind],
  );

  return { create, pending, error, clearError: () => setError(null) };
}

/** Delete's dry-run diff is computed up front (so the confirm modal can enumerate exactly which
 * files disappear) and applied only on explicit confirm — the modal's onConfirm callback IS the
 * apply step, never triggered by merely opening the modal. */
export function useDeleteSkill() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();

  const dryRun = useCallback(
    (surfacePath: string) => dryRunDeleteSkill(surfacePath, { projectDir }),
    [projectDir],
  );

  const apply = useCallback(
    async (surfacePath: string, diff: Awaited<ReturnType<typeof dryRunDeleteSkill>>) => {
      const result = await applyDeleteSkill(surfacePath, diff, { projectDir });
      await queryClient.invalidateQueries({ queryKey: ["skills"] });
      return result;
    },
    [projectDir, queryClient],
  );

  return { dryRun, apply };
}

export function useRenameSkill() {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dryRun = useCallback(
    (surfacePath: string, newName: string) => dryRunRenameSkill(surfacePath, newName, { projectDir }),
    [projectDir],
  );

  const apply = useCallback(
    async (surfacePath: string, diff: Awaited<ReturnType<typeof dryRunRenameSkill>>["diff"]) => {
      setPending(true);
      setError(null);
      try {
        const result = await applyRenameSkill(surfacePath, diff, { projectDir });
        await queryClient.invalidateQueries({ queryKey: ["skills"] });
        return result;
      } catch (err) {
        const message =
          err instanceof SkillNameCollisionError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Rename failed.";
        setError(message);
        throw err;
      } finally {
        setPending(false);
      }
    },
    [projectDir, queryClient],
  );

  return { dryRun, apply, pending, error, clearError: () => setError(null) };
}
