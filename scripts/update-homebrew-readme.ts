import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const INSTALL_LINE = "brew install amitray007/tap/ccstack";
const FORMULA_ROW =
  "| `ccstack` | Claude Code configuration control surface                    |";

export function updateHomebrewReadme(contents: string): string {
  let updated = contents;

  if (!updated.includes(INSTALL_LINE)) {
    const tracksInstall = "brew install amitray007/tap/tracks";
    if (!updated.includes(tracksInstall)) {
      throw new Error("Could not find the Tracks install line in the tap README.");
    }
    updated = updated.replace(tracksInstall, `${tracksInstall}\n${INSTALL_LINE}`);
  }

  const upgradeLine = updated.match(/^brew upgrade .*# CLIs$/m)?.[0];
  if (!upgradeLine) throw new Error("Could not find the CLI upgrade line in the tap README.");
  if (!upgradeLine.split("#", 1)[0]!.trim().split(/\s+/).includes("ccstack")) {
    updated = updated.replace(
      upgradeLine,
      upgradeLine.replace(/(\s+# CLIs)$/, " ccstack$1"),
    );
  }

  if (!updated.includes("| `ccstack` |")) {
    const formulaStart = updated.indexOf("## Formulae");
    if (formulaStart < 0) throw new Error("Could not find the Formulae section in the tap README.");
    const formulaEnd = updated.indexOf("\n## ", formulaStart + 1);
    const sectionEnd = formulaEnd < 0 ? updated.length : formulaEnd;
    const section = updated.slice(formulaStart, sectionEnd);
    const rows = [...section.matchAll(/^\|.*\|$/gm)];
    const lastRow = rows.at(-1);
    if (!lastRow || lastRow.index === undefined) {
      throw new Error("Could not find the Formulae table in the tap README.");
    }
    const insertion = formulaStart + lastRow.index + lastRow[0].length;
    updated = `${updated.slice(0, insertion)}\n${FORMULA_ROW}${updated.slice(insertion)}`;
  }

  return updated;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: bun run scripts/update-homebrew-readme.ts <README.md>");
  const absolutePath = resolve(path);
  const before = readFileSync(absolutePath, "utf8");
  const after = updateHomebrewReadme(before);
  writeFileSync(absolutePath, after, "utf8");
  console.log(after === before ? `${absolutePath} is already current.` : `Updated ${absolutePath}`);
}
