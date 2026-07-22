import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, FolderOpen, GitBranch, Globe2 } from "lucide-react";
import { useAppScope } from "../contexts/ScopeContext";
import { usePluginProjects } from "../hooks/usePluginProjects";
import { pickProjectFolder, resolveProjectFolder, type ProjectContextResponse } from "../lib/skills-api";

export function ScopeSelector({ compact = false }: { compact?: boolean }) {
  const { scope, recentProject, selectGlobal, selectProject } = useAppScope();
  const { data: pluginProjects = [] } = usePluginProjects();
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"picker" | "path" | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pickerButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setPath(scope.kind === "project" ? scope.projectDir : recentProject?.projectDir ?? "");
    setError(null);
    requestAnimationFrame(() => pickerButtonRef.current?.focus());
  }, [open, recentProject?.projectDir, scope]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const update = () => {
      const trigger = triggerRef.current;
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const rect = trigger.getBoundingClientRect();
      const width = panel.getBoundingClientRect().width;
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
      setPosition({ left, top: Math.min(rect.bottom + 8, window.innerHeight - 8) });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      const node = event.target as Node;
      if (triggerRef.current?.contains(node) || panelRef.current?.contains(node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function activateProject(project: ProjectContextResponse) {
    selectProject({
      kind: "project",
      projectDir: project.dir,
      label: project.label,
      isGitRepository: project.isGitRepository,
    });
    setOpen(false);
  }

  async function selectProjectFolder(folder: string) {
    setPendingAction("path");
    setError(null);
    try {
      const project = await resolveProjectFolder(folder);
      activateProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not use that project folder.");
    } finally {
      setPendingAction(null);
    }
  }

  async function openNativePicker() {
    setPendingAction("picker");
    setError(null);
    try {
      const project = await pickProjectFolder();
      if (project) activateProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the folder picker.");
    } finally {
      setPendingAction(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!path.trim() || pendingAction) return;
    void selectProjectFolder(path);
  }

  const label = scope.kind === "user" ? "Global" : scope.label;
  const registeredProjects = pluginProjects.filter((project) => project.dir !== recentProject?.projectDir);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Scope: ${label}`}
        onClick={() => setOpen((value) => !value)}
        className={[
          "touch-control flex min-w-0 shrink-0 items-center gap-2 rounded-control border border-border bg-bg-raised text-left text-ui text-text hover:border-border-strong active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
          compact ? "h-8 max-w-[180px] px-2" : "scope-trigger w-full px-3",
        ].join(" ")}
      >
        {scope.kind === "user" ? (
          <Globe2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-faint" />
        ) : (
          <FolderOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-faint" />
        )}
        {!compact ? <span className="shrink-0 text-xs text-text-faint">Scope</span> : null}
        <span className="min-w-0 truncate font-medium">{label}</span>
        <ChevronDown aria-hidden="true" className="ml-auto h-3.5 w-3.5 shrink-0 text-text-faint" />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Choose scope"
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                visibility: position ? "visible" : "hidden",
                maxHeight: position ? `calc(100vh - ${position.top + 8}px)` : undefined,
              }}
              className="fixed z-[var(--z-dialog)] w-[360px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-panel border border-border bg-bg-raised p-1.5 shadow-[var(--shadow-medium)]"
            >
              <button
                type="button"
                onClick={() => {
                  selectGlobal();
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-bg-active"
              >
                <Globe2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block text-ui font-medium text-text">Global</span>
                  <span className="block text-xs leading-5 text-text-faint">User-level configuration shared across projects.</span>
                </span>
                {scope.kind === "user" ? <Check aria-hidden="true" className="mt-0.5 h-4 w-4 text-text" /> : null}
              </button>

              {recentProject ? (
                <button
                  type="button"
                  disabled={pendingAction !== null}
                  onClick={() => void selectProjectFolder(recentProject.projectDir)}
                  className="mt-0.5 flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-bg-active disabled:opacity-60"
                >
                  <FolderOpen aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-ui font-medium text-text">
                      <span className="truncate">{recentProject.label}</span>
                      {recentProject.isGitRepository ? (
                        <GitBranch aria-label="Git repository" className="h-3 w-3 shrink-0 text-text-faint" />
                      ) : null}
                    </span>
                    <span className="block truncate font-mono text-[11px] leading-5 text-text-faint">
                      {recentProject.projectDir}
                    </span>
                  </span>
                  {scope.kind === "project" && scope.projectDir === recentProject.projectDir ? (
                    <Check aria-hidden="true" className="mt-0.5 h-4 w-4 text-text" />
                  ) : null}
                </button>
              ) : null}

              {registeredProjects.length > 0 ? (
                <div className="mt-1.5 border-t border-border-subtle pt-1.5">
                  <p className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">
                    Projects with plugins
                  </p>
                  {registeredProjects.map((project) => (
                    <button
                      key={project.dir}
                      type="button"
                      onClick={() => {
                        selectProject({
                          kind: "project",
                          projectDir: project.dir,
                          label: project.label,
                          isGitRepository: project.isGitRepository,
                        });
                        setOpen(false);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-bg-active active:scale-[0.99]"
                    >
                      <FolderOpen aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-ui font-medium text-text">
                          <span className="truncate">{project.label}</span>
                          {project.isGitRepository ? (
                            <GitBranch aria-label="Git repository" className="h-3 w-3 shrink-0 text-text-faint" />
                          ) : null}
                        </span>
                        <span className="block truncate font-mono text-[11px] leading-5 text-text-faint">{project.dir}</span>
                      </span>
                      <span className="mt-0.5 shrink-0 text-xs tabular-nums text-text-faint">
                        {project.installCount}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              <form onSubmit={submit} className="mt-1.5 border-t border-border-subtle px-2.5 pb-2 pt-2.5">
                <label htmlFor="project-folder" className="block text-xs font-medium text-text-muted">
                  {recentProject ? "Choose another project" : "Choose a project"}
                </label>
                <p className="mt-0.5 text-xs leading-5 text-text-faint">
                  Select a folder in Finder. Nested folders resolve to their Git root.
                </p>
                <button
                  ref={pickerButtonRef}
                  type="button"
                  disabled={pendingAction !== null}
                  onClick={() => void openNativePicker()}
                  className="touch-control mt-2 flex h-8 w-full items-center justify-center gap-2 rounded-control border border-border bg-bg-app px-3 text-ui font-medium text-text hover:border-border-strong active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                >
                  <FolderOpen aria-hidden="true" className="h-3.5 w-3.5" />
                  {pendingAction === "picker" ? "Waiting for Finder…" : "Choose folder in Finder…"}
                </button>

                <div className="my-2.5 flex items-center gap-2 text-[11px] text-text-faint" aria-hidden="true">
                  <span className="h-px flex-1 bg-border-subtle" />
                  or paste an absolute path
                  <span className="h-px flex-1 bg-border-subtle" />
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    ref={inputRef}
                    id="project-folder"
                    value={path}
                    onChange={(event) => {
                      setPath(event.target.value);
                      setError(null);
                    }}
                    spellCheck={false}
                    placeholder="/path/to/project"
                    className="touch-control h-8 min-w-0 flex-1 rounded-control border border-border bg-bg-app px-2.5 font-mono text-xs text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!path.trim() || pendingAction !== null}
                    className="touch-control h-8 shrink-0 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {pendingAction === "path" ? "Checking…" : "Use project"}
                  </button>
                </div>
                {error ? <p role="alert" className="mt-2 text-xs text-danger">{error}</p> : null}
                <p className="mt-2 text-[11px] leading-4 text-text-faint">
                  Project changes write to <span className="font-mono">.claude/settings.json</span> and new skills to <span className="font-mono">.claude/skills/</span>.
                </p>
              </form>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
