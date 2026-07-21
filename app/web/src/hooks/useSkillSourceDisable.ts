import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UndoToastState } from "../components/skills/UndoToast";
import type { SkillSection } from "../lib/skill-sections";
import {
  applySkillSourceState,
  dryRunSkillSourceState,
  reverseDiff,
  type ApplyResult,
} from "../lib/skills-api";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../contexts/ScopeContext";

/**
 * One-click source skill state. This intentionally controls the skills in a source, not the
 * whole plugin: plugin agents/hooks/MCP servers remain untouched. Every bulk change keeps a
 * real undo by reversing the exact settings diff, including managed plugin-skill shadows.
 */
export function useSkillSourceDisable(
  showToast: (toast: UndoToastState | null) => void,
) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const requestScope = useMemo(
    () => ({ scope: scopeWriteTarget(scope), projectDir: scopeProjectDir(scope) }),
    [scope],
  );

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["skills"] }),
    [queryClient],
  );

  const requireSuccess = useCallback((result: ApplyResult, label: string) => {
    if (result.status === "conflict") {
      throw new Error(`${label} changed elsewhere. Reload and try again.`);
    }
  }, []);

  const setSourceEnabled = useCallback(
    async (section: SkillSection, enabled: boolean) => {
      try {
        const { diff, affectedCount } = await dryRunSkillSourceState(section.key, enabled, requestScope);
        requireSuccess(await applySkillSourceState(section.key, diff, requestScope), section.heading);
        await refresh();
        showToast({
          message: `${enabled ? "Enabled" : "Disabled"} ${affectedCount} skill${affectedCount === 1 ? "" : "s"} in '${section.heading}'.`,
          onUndo: () => {
            void (async () => {
              try {
                const undo = reverseDiff(diff, `Restore '${section.heading}' skill states`);
                requireSuccess(await applySkillSourceState(section.key, undo, requestScope), section.heading);
                await refresh();
                showToast({
                  message: `Restored '${section.heading}' skill states.`,
                  onUndo: () => {},
                });
              } catch {
                showToast({
                  message: `Could not restore '${section.heading}' skill states.`,
                  onUndo: () => {},
                });
              }
            })();
          },
        });
      } catch (error) {
        showToast({
          message: `Could not ${enabled ? "enable" : "disable"} '${section.heading}' skills.`,
          onUndo: () => {},
        });
        throw error;
      }
    },
    [refresh, requestScope, requireSuccess, showToast],
  );

  return { setSourceEnabled };
}
