import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

type CompileTarget =
  | "bun-darwin-arm64"
  | "bun-darwin-x64"
  | "bun-linux-arm64"
  | "bun-linux-x64-baseline";

const SUPPORTED_COMPILE_TARGETS = new Set<CompileTarget>([
  "bun-darwin-arm64",
  "bun-darwin-x64",
  "bun-linux-arm64",
  "bun-linux-x64-baseline",
]);

const repoRoot = resolve(import.meta.dir, "..");
const webRoot = join(repoRoot, "app/server/dist-web");
const entryPath = join(repoRoot, "dist/.ccstack-cli-entry.ts");
const outputPath = resolve(repoRoot, process.env.CCSTACK_BUILD_OUTFILE ?? "dist/ccstack");
const compileTarget = parseCompileTarget(process.env.CCSTACK_BUILD_TARGET);

if (!existsSync(join(webRoot, "index.html"))) {
  throw new Error('Web bundle missing. Run "bun run build:web" before "bun run build:cli".');
}

const webFiles = walkFiles(webRoot);
const imports = webFiles.map((path, index) => {
  return `import asset${index} from ${JSON.stringify(modulePath(dirname(entryPath), path))} with { type: "file" };`;
});
const assetEntries = webFiles.map((path, index) => {
  const route = `/${relative(webRoot, path).split(sep).join("/")}`;
  return `  [${JSON.stringify(route)}, Bun.file(asset${index})],`;
});

mkdirSync(dirname(entryPath), { recursive: true });
writeFileSync(
  entryPath,
  [
    `import { main } from ${JSON.stringify(modulePath(dirname(entryPath), join(repoRoot, "cli/src/index.ts")))};`,
    ...imports,
    "",
    "const webAssets = new Map<string, Blob>([",
    ...assetEntries,
    "]);",
    "",
    "await main(process.argv.slice(2), { webAssets });",
    "",
  ].join("\n"),
  "utf8",
);

try {
  const result = await Bun.build({
    entrypoints: [entryPath],
    compile: {
      ...(compileTarget ? { target: compileTarget } : {}),
      outfile: outputPath,
    },
    minify: true,
    sourcemap: "linked",
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("Failed to compile the ccstack CLI.");
  }
  console.log(`Compiled ${outputPath} with ${webFiles.length} embedded web assets.`);
} finally {
  try {
    unlinkSync(entryPath);
  } catch {
    // The entry is generated build output and may not exist after an early build failure.
  }
}

function walkFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(root, entry.name);
      return entry.isDirectory() ? walkFiles(path) : [path];
    })
    .sort();
}

function modulePath(fromDirectory: string, target: string): string {
  const path = relative(fromDirectory, target).split(sep).join("/");
  return path.startsWith(".") ? path : `./${path}`;
}

function parseCompileTarget(value: string | undefined): CompileTarget | undefined {
  if (!value) return undefined;
  if (!SUPPORTED_COMPILE_TARGETS.has(value as CompileTarget)) {
    throw new Error(`Unsupported CCSTACK_BUILD_TARGET: ${value}`);
  }
  return value as CompileTarget;
}
