# DEFECT — W1 reformats settings keys it did not touch

**Found:** 2026-07-21, during review of W1/W2 (`feat/w1-w2-skills-toggle`, commit `cb2da9c`).
**Severity:** high — violates plan.md's forward-compat rule and produces noisy git diffs in
files that are checked into users' repositories.
**Status:** open. Must be fixed before W1 is merged.

## What happens

Writing `skillOverrides` reformats *unrelated* keys in the same file.

Fixture before (hand-written, as a user would have it):
```jsonc
{
  // a comment the writer must preserve
  "model": "opus",
  "someUnknownKey": { "nested": true },
  "permissions": { "allow": ["Bash(git *)"] },
}
```

After a single `skillOverrides` write:
```jsonc
{
  // a comment the writer must preserve
  "model": "opus",
  "someUnknownKey": { "nested": true },
  "permissions": {
    "allow": [
      "Bash(git *)"
    ]
  },
  "skillOverrides": {
    "real-skill": "off"
  },
}
```

`permissions.allow` went from one line to four. **We never touched that key.**

Good news: the comment, the unknown key, and the trailing comma all survive. The bug is
narrower than "the writer is unsafe" — but it is real.

## Root cause — isolated to one line

Not the library's fault, and not the trailing comma (both were ruled out by bisection).
The trigger is **passing `formattingOptions` to `modify()`**, which makes `jsonc-parser`
re-format the whole document rather than only the spliced range:

```js
// reformats every sibling:
applyEdits(src, modify(src, ["k"], "v", { formattingOptions: {insertSpaces:true, tabSize:2, eol:"\n"} }))
//  { "permissions": {\n    "allow": [\n      "x"\n    ]\n  },\n  "k": "v"\n}

// preserves siblings, but no spacing around the insert:
applyEdits(src, modify(src, ["k"], "v", {}))
//  { "permissions": { "allow": ["x"] },"k": "v" }
```

`app/server/src/core/jsonc-edit.ts` passes `formattingOptions` on every `modify()` call. The
module's own header comment states the opposite of what the code does — it claims "only the byte
range touched by a change is rewritten, and every untouched key, its formatting, and its position
survive byte-for-byte." That is the correct requirement; the implementation does not meet it.

## Why the unit's own tests missed it

`jsonc-edit.test.ts` asserts that **comments and trailing commas** round-trip — which they do.
It does not assert that an **untouched sibling key keeps its original formatting**. The fixtures
were written in the same expanded style that `modify()` outputs, so a reformat was invisible.

This is the "assert the fixture, not just the outcome" lesson from `merge-semantics-tests.md`
appearing in a new guise: the fixture has to contain the thing that would break.

## Required fix

1. Do not pass `formattingOptions` on edits to an existing document; splice only.
2. Handle spacing for the inserted range explicitly (the reason `formattingOptions` was passed).
   Options: format only the inserted range, or synthesise the insert text with correct
   indentation derived from `detectFormatting()`, which already exists in the module.
3. `formattingOptions` remains correct for the **create-from-empty** path, where there are no
   siblings to preserve.

## Regression tests this needs

- A fixture whose sibling keys are in a **compact** style (`{ "allow": ["x"] }` on one line);
  after a write, those bytes must be **identical**.
- Mixed indentation (2-space file, 4-space file, tab file) — each preserved.
- CRLF file stays CRLF.
- The existing comment / trailing-comma / unknown-key assertions stay.
- Assert on **exact bytes of the untouched region**, not on a parsed round-trip — parsing hides
  formatting, which is precisely what is being lost.
