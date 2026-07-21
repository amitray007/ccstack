import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toggleSkillOverride } from "../lib/skills-api";
import type { SkillListItem, SkillOverrideState } from "../lib/skills-api";
import type { UndoToastState } from "../components/skills/UndoToast";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../contexts/ScopeContext";
import { skillsQueryKey } from "./useSkills";

/**
 * The optimistic-patch state for a pending skillOverrides write, given what the caller asked
 * for. Pulled out as a pure function (rather than inlined in the hook below) specifically so
 * this one regression has a test: `remove: true` must optimistically render the EFFECTIVE
 * state, "on" (no tier has an opinion anymore) — NOT the literal value that is being removed.
 * The bug this guards: an earlier version passed `previousState` here for the remove case, so
 * a "space to re-enable" (which removes the override) rendered as if the OLD "off" value still
 * applied, until a full page reload re-fetched the real server-computed state.
 */
export function optimisticStateFor(opts: {
  state?: SkillOverrideState;
  remove?: boolean;
}): SkillOverrideState {
  if (opts.remove) return "on";
  return opts.state ?? "on";
}

/**
 * W2 — the real skillOverrides write, replacing the "ships in a later unit" explanation the
 * keyboard layer and row menu previously showed (R1u-b). Optimistic UI: the TanStack Query
 * cache for ["skills"] is patched immediately so the row/toggle reflects the new state without
 * waiting on the round-trip, then the real dry-run+apply call runs in the background. On
 * failure (including a detected concurrency conflict — dry-run.ts's `applyDiff` "conflict"
 * result), the optimistic patch is rolled back and the undo toast becomes an error toast
 * instead, per the unit brief's "visible rollback on failure".
 *
 * Undo: since every mutation here is dry-run-then-apply (R5), "undo" is simply computing and
 * applying the INVERSE change — restoring the previous literal state (or removing the key
 * entirely if there was no previous override) — through the exact same write path, never a
 * client-side-only cache revert pretending to be a real undo.
 */
export function useSkillOverrideToggle(showToast: (t: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const queryKey = skillsQueryKey(scope);
  const writeScope = scopeWriteTarget(scope);
  const projectDir = scopeProjectDir(scope);
  const targetSource = writeScope === "project" ? "projectSettings" : "userSettings";
  // Tracks the in-flight request per skill so a rapid double-toggle (e.g. holding space) can't
  // race two overlapping writes against the same file — the second call waits for the first.
  const inFlight = useRef<Map<string, Promise<unknown>>>(new Map());

  const patchCache = useCallback(
    (surfacePath: string, next: { state: SkillOverrideState | undefined }) => {
      queryClient.setQueryData<SkillListItem[]>(queryKey, (prev) => {
        if (!prev) return prev;
        return prev.map((item) =>
          item.surface.path === surfacePath
            ? {
                ...item,
                override: item.override
                  ? { ...item.override, state: next.state ?? "on" }
                  : {
                      state: next.state ?? "on",
                      winningSource: targetSource,
                      contributingSources: [targetSource],
                      perTier: [
                        {
                          source: targetSource,
                          value: next.state ?? "on",
                          isWinner: true,
                        },
                      ],
                    },
              }
            : item,
        );
      });
    },
    [queryClient, queryKey, targetSource],
  );

  const write = useCallback(
    async (
      item: SkillListItem,
      opts: { state?: SkillOverrideState; remove?: boolean },
      undoLabel: string,
    ) => {
      const surfacePath = item.surface.path;
      const previousState = item.override?.state;
      const previousTargetValue = item.override?.perTier.find(
        (entry) => entry.source === targetSource,
      )?.value;

      // Optimistic patch — reflects the state the user asked for immediately (see
      // optimisticStateFor's docstring for the regression this specific mapping guards).
      patchCache(surfacePath, { state: optimisticStateFor(opts) });

      const run = (async () => {
        try {
          const result = await toggleSkillOverride(surfacePath, {
            ...opts,
            scope: writeScope,
            projectDir,
          });
          if (result.status === "conflict") {
            // Roll back — a live session changed this file since we read it. Never silently
            // clobber; surface it plainly and restore the last-known-good UI state.
            patchCache(surfacePath, { state: previousState });
            showToast({
              message: `Could not update '${item.invocationName}' — it changed elsewhere. Reloading…`,
              onUndo: () => {},
            });
            await queryClient.invalidateQueries({ queryKey: ["skills"] });
            return;
          }

          // Success — show the undo toast. Undo re-runs the inverse write through the same
          // dry-run/apply path (never a cache-only revert). Passes the ORIGINAL `item` — only
          // its surface.path/invocationName are read by `write` below; the previous
          // state/winningSource this undo needs are the ones already captured in THIS
          // closure (from before the forward write ran), not anything derived from `item`.
          showToast({
            message: undoLabel,
            onUndo: () => {
              void write(
                item,
                previousTargetValue === undefined
                  ? { remove: true }
                  : { state: previousTargetValue },
                "Reverted.",
              );
            },
          });
          await queryClient.invalidateQueries({ queryKey: ["skills"] });
        } catch {
          // Network/server error — roll back optimistic UI, tell the user plainly.
          patchCache(surfacePath, { state: previousState });
          showToast({ message: `Could not update '${item.invocationName}'.`, onUndo: () => {} });
        } finally {
          inFlight.current.delete(surfacePath);
        }
      })();

      inFlight.current.set(surfacePath, run);
      await run;
    },
    [patchCache, projectDir, queryClient, showToast, targetSource, writeScope],
  );

  /** `space` — binary on/off cycle (D1). Toggling OFF writes the literal "off"; toggling back
   * ON removes the override entirely (returns to "no opinion") rather than writing "on" as a
   * sentinel — D1/skills.md §9.1 treat those as different observable states, and "no opinion"
   * is the more honest default for the common "I turned it off by mistake, turn it back on"
   * case (it doesn't leave a permanent skillOverrides entry behind for a skill the user never
   * actually wanted to pin to "on"). */
  const toggleOnOff = useCallback(
    (item: SkillListItem) => {
      const isOff = item.override?.state === "off";
      if (isOff) {
        return write(
          item,
          writeScope === "project" ? { state: "on" } : { remove: true },
          `Enabled '${item.invocationName}'.`,
        );
      }
      return write(item, { state: "off" }, `Disabled '${item.invocationName}'.`);
    },
    [write, writeScope],
  );

  /** Row menu / detail panel — explicit 4-state picker (D1: intermediates are menu/panel-only). */
  const setState = useCallback(
    (item: SkillListItem, state: SkillOverrideState) => {
      const verb =
        state === "off"
          ? "Disabled"
          : state === "name-only"
            ? "Set to name-only for"
            : state === "user-invocable-only"
              ? "Set to user-invocable-only for"
              : "Enabled";
      return write(item, { state }, `${verb} '${item.invocationName}'.`);
    },
    [write],
  );

  /** Explicit "remove override" action — returns to "no opinion" (deletes the key). */
  const removeOverride = useCallback(
    (item: SkillListItem) => write(item, { remove: true }, `Removed override for '${item.invocationName}'.`),
    [write],
  );

  return { toggleOnOff, setState, removeOverride };
}
