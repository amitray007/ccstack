import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import packageJson from "../package.json";
import {
  RELEASE_TARGETS,
  artifactName,
  assertReleaseVersion,
  type ReleaseTarget,
} from "./release-tools";

const repoRoot = resolve(import.meta.dir, "..");
const version = process.argv[2] ?? "";
const targetFlag = readTargetFlag(process.argv.slice(3));
const outputRoot = resolve(repoRoot, process.env.CCSTACK_RELEASE_DIR ?? "release");

assertReleaseVersion(version, packageJson.version);

const targets = targetFlag
  ? RELEASE_TARGETS.filter((target) => target.slug === targetFlag)
  : RELEASE_TARGETS;
if (targets.length === 0) throw new Error(`Unknown release target: ${targetFlag}`);

await run(["bun", "run", "build:web"]);

mkdirSync(outputRoot, { recursive: true });
const checksums: string[] = [];
for (const target of targets) {
  const stage = join(outputRoot, `.stage-${target.slug}`);
  const binary = join(stage, "ccstack");
  const archive = join(outputRoot, artifactName(version, target));
  rmSync(stage, { recursive: true, force: true });
  rmSync(archive, { force: true });
  mkdirSync(stage, { recursive: true });

  await run(["bun", "run", "scripts/build-cli.ts"], {
    CCSTACK_BUILD_OUTFILE: binary,
    CCSTACK_BUILD_TARGET: target.bunTarget,
  });
  chmodSync(binary, 0o755);
  if (isNativeTarget(target)) {
    const output = await run([binary, "--version"], {}, true);
    if (output.trim() !== version) {
      throw new Error(`Packaged ${target.slug} binary reported version ${output.trim()}.`);
    }
  }

  await createArchive(stage, archive);
  const checksum = await sha256(archive);
  checksums.push(`${checksum}  ${artifactName(version, target)}`);
  rmSync(stage, { recursive: true, force: true });
  console.log(`Packaged ${archive}`);
}

const checksumPath = join(outputRoot, "SHA256SUMS");
writeFileSync(checksumPath, `${checksums.join("\n")}\n`, "utf8");
console.log(`Wrote ${checksumPath}`);

function readTargetFlag(args: string[]): string | undefined {
  if (args.length === 0) return undefined;
  if (args.length === 2 && args[0] === "--target" && args[1]) return args[1];
  throw new Error("Usage: bun run release:package <version> [--target <platform-arch>]");
}

async function run(
  command: string[],
  extraEnv: Record<string, string> = {},
  capture = false,
): Promise<string> {
  const process = Bun.spawn(command, {
    cwd: repoRoot,
    env: { ...Bun.env, ...extraEnv },
    stdout: capture ? "pipe" : "inherit",
    stderr: "inherit",
  });
  const output = capture ? await new Response(process.stdout).text() : "";
  const exitCode = await process.exited;
  if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${exitCode}.`);
  return output;
}

async function createArchive(stage: string, archive: string): Promise<void> {
  const tarVersion = await run(["tar", "--version"], {}, true).catch(() => "");
  const baseArguments = ["-czf", archive, "-C", stage, "ccstack"];
  const argumentsForTar = tarVersion.includes("GNU tar")
    ? [
        "--sort=name",
        `--mtime=@${sourceDateEpoch()}`,
        "--owner=0",
        "--group=0",
        "--numeric-owner",
        ...baseArguments,
      ]
    : baseArguments;
  await run(["tar", ...argumentsForTar], { COPYFILE_DISABLE: "1" });
}

function sourceDateEpoch(): string {
  const result = Bun.spawnSync(["git", "log", "-1", "--format=%ct"], {
    cwd: repoRoot,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw new Error("Could not determine the source commit timestamp.");
  return result.stdout.toString().trim();
}

async function sha256(path: string): Promise<string> {
  if (!existsSync(path)) throw new Error(`Release artifact missing: ${path}`);
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(readFileSync(path));
  return hasher.digest("hex");
}

function isNativeTarget(target: ReleaseTarget): boolean {
  const nativeOs = process.platform === "darwin" ? "darwin" : process.platform;
  return target.os === nativeOs && target.arch === process.arch;
}
