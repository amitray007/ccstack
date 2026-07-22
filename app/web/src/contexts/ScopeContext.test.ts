import { describe, expect, test } from "bun:test";
import { updateRecentProjects, type ProjectScope } from "./ScopeContext";

function project(index: number, label = `project-${index}`): ProjectScope {
  return {
    kind: "project",
    projectDir: `/projects/${index}`,
    label,
    isGitRepository: true,
  };
}

describe("recent project ordering", () => {
  test("puts a newly selected project first without losing earlier folders", () => {
    expect(updateRecentProjects([project(1), project(2)], project(3)).map((item) => item.projectDir))
      .toEqual(["/projects/3", "/projects/1", "/projects/2"]);
  });

  test("moves a reused project to the top and refreshes its metadata", () => {
    const updated = updateRecentProjects([project(1, "old"), project(2)], project(1, "renamed"));
    expect(updated.map((item) => item.projectDir)).toEqual(["/projects/1", "/projects/2"]);
    expect(updated[0]?.label).toBe("renamed");
  });

  test("caps persisted history so the popover remains manageable", () => {
    const current = Array.from({ length: 12 }, (_, index) => project(index));
    const updated = updateRecentProjects(current, project(99));
    expect(updated).toHaveLength(12);
    expect(updated[0]?.projectDir).toBe("/projects/99");
    expect(updated.some((item) => item.projectDir === "/projects/11")).toBe(false);
  });
});
