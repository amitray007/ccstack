export interface ReleaseTarget {
  slug: "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64";
  bunTarget:
    | "bun-darwin-arm64"
    | "bun-darwin-x64"
    | "bun-linux-arm64"
    | "bun-linux-x64-baseline";
  os: "darwin" | "linux";
  arch: "arm64" | "x64";
}

export const RELEASE_TARGETS: readonly ReleaseTarget[] = [
  {
    slug: "darwin-arm64",
    bunTarget: "bun-darwin-arm64",
    os: "darwin",
    arch: "arm64",
  },
  {
    slug: "darwin-x64",
    bunTarget: "bun-darwin-x64",
    os: "darwin",
    arch: "x64",
  },
  {
    slug: "linux-arm64",
    bunTarget: "bun-linux-arm64",
    os: "linux",
    arch: "arm64",
  },
  {
    slug: "linux-x64",
    bunTarget: "bun-linux-x64-baseline",
    os: "linux",
    arch: "x64",
  },
] as const;

const SEMVER_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export function assertReleaseVersion(version: string, packageVersion: string): void {
  if (!SEMVER_PATTERN.test(version)) {
    throw new Error(`Invalid release version: ${version}`);
  }
  if (version !== packageVersion) {
    throw new Error(
      `Package version ${packageVersion} does not match release version ${version}.`,
    );
  }
}

export function artifactName(version: string, target: ReleaseTarget): string {
  return `ccstack-${version}-${target.slug}.tar.gz`;
}

export function parseChecksums(contents: string): ReadonlyMap<string, string> {
  const checksums = new Map<string, string>();
  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.match(/^([a-f0-9]{64})\s{2}([^/\s]+)$/);
    if (!match || !SHA256_PATTERN.test(match[1]!)) {
      throw new Error(`Invalid SHA256SUMS line: ${line}`);
    }
    if (checksums.has(match[2]!)) {
      throw new Error(`Duplicate checksum entry: ${match[2]}`);
    }
    checksums.set(match[2]!, match[1]!);
  }
  return checksums;
}

export function renderHomebrewFormula(
  template: string,
  version: string,
  checksums: ReadonlyMap<string, string>,
): string {
  assertReleaseVersion(version, version);
  const replacements = new Map<string, string>([
    ["VERSION", version],
    ["TAG", `ccstack-v${version}`],
  ]);

  for (const target of RELEASE_TARGETS) {
    const filename = artifactName(version, target);
    const checksum = checksums.get(filename);
    if (!checksum) throw new Error(`Missing checksum for ${filename}.`);
    replacements.set(`${target.slug.toUpperCase().replaceAll("-", "_")}_SHA256`, checksum);
  }

  const rendered = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (placeholder, key: string) => {
    const replacement = replacements.get(key);
    if (!replacement) throw new Error(`Unknown formula placeholder: ${placeholder}`);
    return replacement;
  });
  if (rendered.includes("{{")) throw new Error("Formula contains an unresolved placeholder.");
  return rendered;
}
