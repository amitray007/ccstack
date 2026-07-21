import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type ActiveScope =
  | { kind: "user" }
  | { kind: "project"; projectDir: string; label: string; isGitRepository: boolean };

interface ScopeContextValue {
  scope: ActiveScope;
  scopeKey: string;
  recentProject: Extract<ActiveScope, { kind: "project" }> | null;
  selectGlobal: () => void;
  selectProject: (project: Extract<ActiveScope, { kind: "project" }>) => void;
}

const STORAGE_KEY = "ccstack.active-scope.v1";
const RECENT_PROJECT_KEY = "ccstack.recent-project.v1";
const ScopeContext = createContext<ScopeContextValue | null>(null);

function readStoredScope(): ActiveScope {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { kind: "user" };
    const value = JSON.parse(raw) as Partial<Extract<ActiveScope, { kind: "project" }>>;
    if (
      value.kind === "project" &&
      typeof value.projectDir === "string" &&
      typeof value.label === "string" &&
      typeof value.isGitRepository === "boolean"
    ) {
      return {
        kind: "project",
        projectDir: value.projectDir,
        label: value.label,
        isGitRepository: value.isGitRepository,
      };
    }
  } catch {
    // A malformed/stale browser value should never prevent the app from opening.
  }
  return { kind: "user" };
}

export function ScopeProvider({ children }: { children: ReactNode }) {
  const [scope, setScope] = useState<ActiveScope>(readStoredScope);
  const [recentProject, setRecentProject] = useState<Extract<ActiveScope, { kind: "project" }> | null>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_PROJECT_KEY);
      if (!raw) return scope.kind === "project" ? scope : null;
      const value = JSON.parse(raw) as Extract<ActiveScope, { kind: "project" }>;
      return value.kind === "project" &&
        typeof value.projectDir === "string" &&
        typeof value.label === "string" &&
        typeof value.isGitRepository === "boolean"
        ? value
        : null;
    } catch {
      return scope.kind === "project" ? scope : null;
    }
  });

  const persist = useCallback((next: ActiveScope) => {
    setScope(next);
    if (next.kind === "user") window.localStorage.removeItem(STORAGE_KEY);
    else {
      setRecentProject(next);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.localStorage.setItem(RECENT_PROJECT_KEY, JSON.stringify(next));
    }
  }, []);

  const value = useMemo<ScopeContextValue>(
    () => ({
      scope,
      scopeKey: scope.kind === "user" ? "user" : `project:${scope.projectDir}`,
      recentProject,
      selectGlobal: () => persist({ kind: "user" }),
      selectProject: (project) => persist(project),
    }),
    [persist, recentProject, scope],
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useAppScope(): ScopeContextValue {
  const value = useContext(ScopeContext);
  if (!value) throw new Error("useAppScope must be used inside ScopeProvider");
  return value;
}

export function scopeProjectDir(scope: ActiveScope): string | undefined {
  return scope.kind === "project" ? scope.projectDir : undefined;
}

export function scopeWriteTarget(scope: ActiveScope): "user" | "project" {
  return scope.kind;
}
