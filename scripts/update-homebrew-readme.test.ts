import { expect, test } from "bun:test";
import { updateHomebrewReadme } from "./update-homebrew-readme";

const README = `# homebrew-tap

## Install

\`\`\`sh
# CLI tools (formulae)
brew install amitray007/tap/silo
brew install amitray007/tap/tracks
\`\`\`

## Upgrade

\`\`\`sh
brew upgrade silo tracks      # CLIs
\`\`\`

## Formulae

Command-line tools.

| Formula  | What it is                                             |
| -------- | ------------------------------------------------------ |
| \`silo\`   | Terminal client                                         |
| \`tracks\` | Local-first viewer                                      |

## Contributing
`;

test("adds ccstack to each Homebrew tap README surface", () => {
  const updated = updateHomebrewReadme(README);
  expect(updated).toContain("brew install amitray007/tap/tracks\nbrew install amitray007/tap/ccstack");
  expect(updated).toContain("brew upgrade silo tracks ccstack      # CLIs");
  expect(updated).toContain("| `ccstack` | Claude Code configuration control surface");
  expect(updateHomebrewReadme(updated)).toBe(updated);
});

test("refuses to guess when the tap README contract changes", () => {
  expect(() => updateHomebrewReadme("# homebrew-tap\n")).toThrow(
    "Could not find the Tracks install line",
  );
});
