import { useCallback, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UndoToastState } from "../components/skills/UndoToast";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../contexts/ScopeContext";
import {
  applyCommandSourceState,
  dryRunCommandSourceState,
  toggleCommandOverride,
  type CommandListItem,
} from "../lib/commands-api";
import { reverseDiff, type SkillOverrideState } from "../lib/skills-api";
import { commandsQueryKey } from "./useCommands";

export interface CommandSectionControl {
  key: string;
  heading: string;
  items: CommandListItem[];
}

export function useCommandControls(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const queryKey = commandsQueryKey(scope);
  const writeScope = scopeWriteTarget(scope);
  const projectDir = scopeProjectDir(scope);
  const targetSource = writeScope === "project" ? "projectSettings" : "userSettings";
  const inFlight = useRef<Map<string, Promise<unknown>>>(new Map());

  const patch = useCallback((path: string, state: SkillOverrideState) => {
    queryClient.setQueryData<CommandListItem[]>(queryKey, (previous) => previous?.map((item) =>
      item.surface.path === path
        ? {
            ...item,
            override: item.override
              ? { ...item.override, state }
              : {
                  state,
                  winningSource: targetSource,
                  contributingSources: [targetSource],
                  perTier: [{ source: targetSource, value: state, isWinner: true }],
                },
          }
        : item,
    ));
  }, [queryClient, queryKey, targetSource]);

  const write = useCallback(async (
    item: CommandListItem,
    opts: { state?: SkillOverrideState; remove?: boolean },
    message: string,
  ) => {
    if (item.isPluginCommand) return;
    await inFlight.current.get(item.surface.path);
    const previousState = item.override?.state;
    const previousTargetValue = item.override?.perTier.find((entry) => entry.source === targetSource)?.value;
    patch(item.surface.path, opts.remove ? "on" : (opts.state ?? "on"));
    const run = (async () => {
      try {
        const result = await toggleCommandOverride(item.surface.path, { ...opts, scope: writeScope, projectDir });
        if (result.status === "conflict") throw new Error("conflict");
        showToast({
          message,
          onUndo: () => void write(
            item,
            previousTargetValue === undefined ? { remove: true } : { state: previousTargetValue },
            `Restored '/${item.invocationName}'.`,
          ),
        });
        await queryClient.invalidateQueries({ queryKey: ["commands"] });
      } catch {
        patch(item.surface.path, previousState ?? "on");
        showToast({ message: `Could not update '/${item.invocationName}'.` });
      } finally {
        inFlight.current.delete(item.surface.path);
      }
    })();
    inFlight.current.set(item.surface.path, run);
    await run;
  }, [patch, projectDir, queryClient, showToast, targetSource, writeScope]);

  const toggleOnOff = useCallback((item: CommandListItem) => {
    const enabling = item.override?.state === "off";
    return write(
      item,
      enabling ? (writeScope === "project" ? { state: "on" } : { remove: true }) : { state: "off" },
      `${enabling ? "Enabled" : "Disabled"} '/${item.invocationName}'.`,
    );
  }, [write, writeScope]);

  const requestScope = useMemo(() => ({ scope: writeScope, projectDir }), [projectDir, writeScope]);
  const setSourceEnabled = useCallback(async (section: CommandSectionControl, enabled: boolean) => {
    try {
      const { diff, affectedCount } = await dryRunCommandSourceState(section.key, enabled, requestScope);
      const result = await applyCommandSourceState(section.key, diff, requestScope);
      if (result.status === "conflict") throw new Error("conflict");
      await queryClient.invalidateQueries({ queryKey: ["commands"] });
      showToast({
        message: `${enabled ? "Enabled" : "Disabled"} ${affectedCount} command${affectedCount === 1 ? "" : "s"} in '${section.heading}'.`,
        onUndo: () => void (async () => {
          try {
            const undo = reverseDiff(diff, `Restore '${section.heading}' command states`);
            const undoResult = await applyCommandSourceState(section.key, undo, requestScope);
            if (undoResult.status === "conflict") throw new Error("conflict");
            await queryClient.invalidateQueries({ queryKey: ["commands"] });
            showToast({ message: `Restored '${section.heading}' command states.` });
          } catch {
            showToast({ message: `Could not restore '${section.heading}' command states.` });
          }
        })(),
      });
    } catch {
      showToast({ message: `Could not ${enabled ? "enable" : "disable"} '${section.heading}' commands.` });
      throw new Error("command source state failed");
    }
  }, [queryClient, requestScope, showToast]);

  return { toggleOnOff, setSourceEnabled };
}
