import { describe, expect, test } from "bun:test";
import { middleTruncate } from "./MiddleTruncate";

/**
 * These cases use REAL identifiers from the live corpus. The regression they pin is not
 * "does it insert an ellipsis" but "can a human still tell two rows apart" — which is the
 * property end-truncation destroys for namespaced skills.
 */
describe("middleTruncate", () => {
  test("leaves short strings untouched", () => {
    expect(middleTruncate("codex", 34)).toBe("codex");
    expect(middleTruncate("brainstorming", 34)).toBe("brainstorming");
  });

  test("THE REGRESSION: namespaced siblings stay distinguishable in a narrow column", () => {
    // Real identifiers, all sharing the 21-char prefix "compound-engineering:".
    const real = [
      "compound-engineering:ce-agent-native-architecture",
      "compound-engineering:ce-agent-native-audit",
      "compound-engineering:ce-agent-native-review",
    ];

    // At a narrow width the shared prefix swallows the whole budget, so END truncation
    // renders all three identically — the failure this component exists to prevent.
    const endTruncated = real.map((n) => n.slice(0, 23) + "…");
    expect(new Set(endTruncated).size).toBe(1);

    // Middle truncation keeps them distinct at the same width.
    const truncated = real.map((n) => middleTruncate(n, 24));
    expect(new Set(truncated).size).toBe(real.length);
  });

  test("keeps the discriminating suffix visible", () => {
    const out = middleTruncate("compound-engineering:ce-agent-native-architecture", 34);
    expect(out.endsWith("ive-architecture")).toBe(true);
    expect(out).toContain("…");
    expect(out.length).toBeLessThanOrEqual(34);
  });

  test("never drops the prefix entirely", () => {
    const out = middleTruncate("compound-engineering:ce-agent-native-architecture", 20);
    expect(out[0]).toBe("c");
  });

  test("degenerate widths do not throw or produce nonsense", () => {
    expect(middleTruncate("abcdefghij", 1)).toBe("abcdefghij"); // max<=1 → passthrough
    const tiny = middleTruncate("abcdefghij", 4);
    expect(tiny.length).toBeLessThanOrEqual(4);
    expect(tiny).toContain("…");
  });

  test("exact-fit strings are not truncated", () => {
    const s = "x".repeat(34);
    expect(middleTruncate(s, 34)).toBe(s);
    expect(middleTruncate(s + "y", 34)).toContain("…");
  });
});
