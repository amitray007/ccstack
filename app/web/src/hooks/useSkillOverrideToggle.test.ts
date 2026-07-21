import { describe, expect, test } from "bun:test";
import { optimisticStateFor } from "./useSkillOverrideToggle";

/**
 * Regression test for a real bug found during this unit's browser verification: toggling
 * `real-skill` from "off" back to "on" (space) removes the skillOverrides key entirely (D1 —
 * "no opinion" is a different state from an explicit "on"). The optimistic cache patch was
 * written as `state: opts.remove ? previousState : opts.state`, which patched the UI back to
 * the OLD value ("off") for a remove — so the row visually stayed "disabled" and the header's
 * enabled count didn't move, until a full page reload re-fetched the real (correct) server
 * state showing it enabled. Confirmed live: POST .../apply correctly deleted the key and GET
 * /api/skills correctly reported state "on" the whole time — only the optimistic client patch
 * was wrong.
 */
describe("optimisticStateFor", () => {
  test("remove:true optimistically renders \"on\" (the effective default), not the old value", () => {
    expect(optimisticStateFor({ remove: true })).toBe("on");
  });

  test("remove:true ignores whatever `state` is also passed (remove wins)", () => {
    expect(optimisticStateFor({ remove: true, state: "off" })).toBe("on");
  });

  test("an explicit state write renders that literal state", () => {
    expect(optimisticStateFor({ state: "off" })).toBe("off");
    expect(optimisticStateFor({ state: "name-only" })).toBe("name-only");
    expect(optimisticStateFor({ state: "user-invocable-only" })).toBe("user-invocable-only");
    expect(optimisticStateFor({ state: "on" })).toBe("on");
  });

  test("neither state nor remove defaults to \"on\"", () => {
    expect(optimisticStateFor({})).toBe("on");
  });
});
