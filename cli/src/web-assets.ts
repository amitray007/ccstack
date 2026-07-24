import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

export class WebBundleError extends Error {}

/**
 * Load Vite's built output for source-mode CLI runs. Compiled builds pass embedded Bun
 * files directly to the CLI and never depend on the current working directory.
 */
export function loadWebAssets(root: string): ReadonlyMap<string, Blob> {
  const indexPath = join(root, "index.html");
  if (!existsSync(indexPath)) {
    throw new WebBundleError(
      `Web bundle not found at ${root}. Run "bun run build:web" first.`,
    );
  }

  const assets = new Map<string, Blob>();
  for (const path of walkFiles(root)) {
    const route = `/${relative(root, path).split(sep).join("/")}`;
    assets.set(route, Bun.file(path));
  }
  return assets;
}

function walkFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(root, entry.name);
      return entry.isDirectory() ? walkFiles(path) : [path];
    })
    .sort();
}
