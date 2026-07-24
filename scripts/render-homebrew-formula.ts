import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseChecksums, renderHomebrewFormula } from "./release-tools";

const repoRoot = resolve(import.meta.dir, "..");
const version = process.argv[2] ?? "";
const checksumPath = resolve(repoRoot, process.argv[3] ?? "release/SHA256SUMS");
const outputPath = process.argv[4];
if (!version || !outputPath) {
  throw new Error(
    "Usage: bun run release:formula <version> <SHA256SUMS> <output-formula>",
  );
}

const template = readFileSync(
  resolve(repoRoot, "scripts/ccstack-formula.template.rb"),
  "utf8",
);
const checksums = parseChecksums(readFileSync(checksumPath, "utf8"));
const rendered = renderHomebrewFormula(template, version, checksums);
writeFileSync(resolve(repoRoot, outputPath), rendered, "utf8");
console.log(`Rendered ${resolve(repoRoot, outputPath)}`);
