import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ActiveScope =
  | { kind: "user" }
  | { kind: "project"; projectDir: string; label: string; isGitRepository: boolean };

export type ProjectScope = Extract<ActiveScope, { kind: "project" }>;

interface ScopeContextValue {
  scope: ActiveScope;
  scopeKey: string;
  recentProjects: ProjectScope[];
  selectGlobal: () => void;
  selectProject: (project: ProjectScope) => void;
}

const STORAGE_KEY = "ccstack.active-scope.v1";
const LEGACY_RECENT_PROJECT_KEY = "ccstack.recent-project.v1";
const RECENT_PROJECTS_KEY = "ccstack.recent-projects.v2";
const MAX_RECENT_PROJECTS = 12;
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
  const [recentProjects, setRecentProjects] = useState<ProjectScope[]>(() => {
    try {
      const stored = window.localStorage.getItem(RECENT_PROJECTS_KEY);
      const values = stored ? JSON.parse(stored) as unknown : [];
      let projects = Array.isArray(values) ? values.filter(isProjectScope) : [];
      if (projects.length === 0) {
        const legacy = window.localStorage.getItem(LEGACY_RECENT_PROJECT_KEY);
        const value = legacy ? JSON.parse(legacy) as unknown : null;
        if (isProjectScope(value)) projects = [value];
      }
      if (scope.kind === "project") projects = updateRecentProjects(projects, scope);
      return dedupeRecentProjects(projects).slice(0, MAX_RECENT_PROJECTS);
    } catch {
      return scope.kind === "project" ? [scope] : [];
    }
  });

  useEffect(() => {
    if (recentProjects.length > 0) {
      window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(recentProjects));
    } else {
      window.localStorage.removeItem(RECENT_PROJECTS_KEY);
    }
    window.localStorage.removeItem(LEGACY_RECENT_PROJECT_KEY);
  }, [recentProjects]);

  const persist = useCallback((next: ActiveScope) => {
    setScope(next);
    if (next.kind === "user") window.localStorage.removeItem(STORAGE_KEY);
    else {
      setRecentProjects((current) => {
        return updateRecentProjects(current, next);
      });
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  }, []);

  const value = useMemo<ScopeContextValue>(
    () => ({
      scope,
      scopeKey: scope.kind === "user" ? "user" : `project:${scope.projectDir}`,
      recentProjects,
      selectGlobal: () => persist({ kind: "user" }),
      selectProject: (project) => persist(project),
    }),
    [persist, recentProjects, scope],
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function updateRecentProjects(
  current: ProjectScope[],
  project: ProjectScope,
): ProjectScope[] {
  return [project, ...current.filter((item) => item.projectDir !== project.projectDir)]
    .slice(0, MAX_RECENT_PROJECTS);
}

function dedupeRecentProjects(projects: ProjectScope[]): ProjectScope[] {
  const seen = new Set<string>();
  return projects.filter((project) => {
    if (seen.has(project.projectDir)) return false;
    seen.add(project.projectDir);
    return true;
  });
}

function isProjectScope(value: unknown): value is ProjectScope {
  if (typeof value !== "object" || value === null) return false;
  const project = value as Partial<ProjectScope>;
  return project.kind === "project" &&
    typeof project.projectDir === "string" &&
    typeof project.label === "string" &&
    typeof project.isGitRepository === "boolean";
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
