import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UndoToastState } from "../components/skills/UndoToast";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import {
  applyMcpEnablement,
  previewMcpEnablement,
  type McpInventory,
  type McpServerListItem,
} from "../lib/mcp-api";
import { mcpQueryKey } from "./useMcp";

export function useMcpEnablement(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const queryKey = mcpQueryKey(scope);
  const projectDir = scopeProjectDir(scope);
  const inFlight = useRef<Map<string, Promise<unknown>>>(new Map());

  const patch = useCallback((id: string, enabled: boolean) => {
    queryClient.setQueryData<McpInventory>(queryKey, (previous) => previous
      ? {
          ...previous,
          servers: previous.servers.map((server) => server.id === id
            ? { ...server, enablement: { ...server.enablement, enabled } }
            : server),
        }
      : previous);
  }, [queryClient, queryKey]);

  const setEnabled = useCallback(async (item: McpServerListItem, enabled: boolean) => {
    await inFlight.current.get(item.id);
    const previous = item.enablement.enabled;
    patch(item.id, enabled);
    const operation = { id: item.id, enabled };
    const run = (async () => {
      try {
        const preview = await previewMcpEnablement(operation, projectDir);
        const result = await applyMcpEnablement(operation, preview.fingerprint, projectDir);
        if (result.status === "no-op") throw new Error("no-op");
        showToast({
          message: `${enabled ? "Enabled" : "Disabled"} '${item.name}'. Applies to new Claude sessions.`,
          onUndo: () => void setEnabled(
            { ...item, enablement: { ...item.enablement, enabled } },
            previous,
          ),
        });
        await queryClient.invalidateQueries({ queryKey: ["mcp"] });
      } catch {
        patch(item.id, previous);
        showToast({ message: `Could not ${enabled ? "enable" : "disable"} '${item.name}'.` });
      } finally {
        inFlight.current.delete(item.id);
      }
    })();
    inFlight.current.set(item.id, run);
    await run;
  }, [patch, projectDir, queryClient, showToast]);

  const toggle = useCallback((item: McpServerListItem) =>
    setEnabled(item, !item.enablement.enabled), [setEnabled]);

  return { toggle, setEnabled };
}
