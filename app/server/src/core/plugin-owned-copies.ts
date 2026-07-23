import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeSync,
  type Dirent,
} from "node:fs";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { parseFrontmatter, reserialize } from "./frontmatter";
import type { PluginComponentRef } from "./plugin-components";

/**
 * Reviewed, owned copies of file-backed plugin skills and commands.
 *
 * The browser never supplies a source or destination path to this module. Callers first resolve
 * a canonical PluginComponentRef from the plugin inventory, then pass that discovered record
 * here. The component's install root remains read-only; ccstack writes only to the selected
 * scope's native skills/commands folder and its own `.ccstack/plugin-owned-copies` records.
 */

export type PluginOwnedCopyScope = "user" | "project";
export type PluginOwnedCopyAction = "adopt" | "reset" | "remove";

export interface PluginOwnedCopyInput {
  userDir: string;
  projectDir?: string;
  scope: PluginOwnedCopyScope;
  component: PluginComponentRef;
}

export interface PluginOwnedCopyChange {
  area: "owned" | "baseline" | "metadata";
  action: "create" | "replace" | "delete";
  path: string;
  bytes?: number;
  sha256?: string;
}

export interface PluginOwnedCopyPlan {
  action: PluginOwnedCopyAction;
  componentKey: string;
  newPath: string;
  recordPath: string;
  summary: string;
  fingerprint: string;
  changes: PluginOwnedCopyChange[];
}

export type PluginOwnedCopyApplyResult =
  | {
      status: "applied";
      newPath: string;
      changedFiles: string[];
    }
  | {
      status: "no-op";
      newPath: string;
    }
  | {
      status: "conflict";
      newPath: string;
      message: string;
    };

export type PluginOwnedCopyState =
  | "unadopted"
  | "clean"
  | "owned-modified"
  | "upstream-changed"
  | "diverged"
  | "owned-missing"
  | "upstream-missing";

export interface PluginOwnedCopyInspection {
  adopted: boolean;
  state: PluginOwnedCopyState;
  newPath: string;
  recordPath: string;
  upstream: "unchanged" | "changed" | "missing";
  owned: "unchanged" | "modified" | "missing";
  baselineFingerprint?: string;
  upstreamFingerprint?: string;
  ownedFingerprint?: string;
}

export interface PluginOwnedCopyRecord {
  componentKey: string;
  pluginId: string;
  kind: "skills" | "commands";
  label: string;
  scope: PluginOwnedCopyScope;
  newPath: string;
  recordPath: string;
  inspection: PluginOwnedCopyInspection;
}

interface SnapshotFile {
  relativePath: string;
  bytes: Buffer;
  mode: number;
  sha256: string;
}

interface TreeSnapshot {
  files: SnapshotFile[];
  fingerprint: string;
  totalBytes: number;
}

interface PluginOwnedCopyMetadata {
  version: 1;
  pluginId: string;
  componentKey: string;
  kind: "skills" | "commands";
  label: string;
  scope: PluginOwnedCopyScope;
  sourceRelativePath: string;
  installVersion: string;
  ownedPath: string;
  baselineFingerprint: string;
}

interface ResolvedCopy {
  input: PluginOwnedCopyInput;
  kind: "skills" | "commands";
  sourcePath: string;
  installPath: string;
  sourceRelativePath: string;
  ownedPath: string;
  recordPath: string;
  baselinePath: string;
  metadataPath: string;
  inlineCommandBytes?: Buffer;
}

interface PlannedWrite {
  area: PluginOwnedCopyChange["area"];
  path: string;
  before: Buffer | undefined;
  after: Buffer | undefined;
  mode?: number;
}

interface InternalPlan {
  public: PluginOwnedCopyPlan;
  resolved: ResolvedCopy;
  writes: PlannedWrite[];
  cleanupRoots: string[];
}

const MAX_FILES = 256;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_DEPTH = 20;
const METADATA_FILE = "metadata.json";
const BASELINE_DIR = "upstream";
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function planPluginOwnedCopy(
  input: PluginOwnedCopyInput,
  action: PluginOwnedCopyAction,
): PluginOwnedCopyPlan {
  return buildPlan(input, action).public;
}

export function applyPluginOwnedCopy(
  input: PluginOwnedCopyInput,
  action: PluginOwnedCopyAction,
  expectedFingerprint: string,
): PluginOwnedCopyApplyResult {
  let plan: InternalPlan;
  try {
    plan = buildPlan(input, action);
  } catch (error) {
    return {
      status: "conflict",
      newPath: safeOwnedPathHint(input),
      message: error instanceof Error ? error.message : "The reviewed plugin copy is no longer valid.",
    };
  }
  if (plan.public.fingerprint !== expectedFingerprint) {
    return {
      status: "conflict",
      newPath: plan.public.newPath,
      message: "The plugin source or owned copy changed after review. Review the change again.",
    };
  }

  for (const write of plan.writes) {
    const current = readRegularFileOrUndefined(write.path);
    if (!buffersEqual(current, write.before)) {
      return {
        status: "conflict",
        newPath: plan.public.newPath,
        message: "The plugin source or owned copy changed after review. Review the change again.",
      };
    }
  }

  const changedFiles: string[] = [];
  for (const write of plan.writes) {
    if (buffersEqual(write.before, write.after)) continue;
    assertWritePath(plan.resolved, write);
    writeFileAtomic(write.path, write.after, write.mode);
    changedFiles.push(write.path);
  }
  for (const root of plan.cleanupRoots) {
    assertCleanupRoot(plan.resolved, root);
    removeEmptyDirectories(root);
  }

  return changedFiles.length === 0
    ? { status: "no-op", newPath: plan.public.newPath }
    : { status: "applied", newPath: plan.public.newPath, changedFiles };
}

export function inspectPluginOwnedCopy(
  input: PluginOwnedCopyInput,
): PluginOwnedCopyInspection {
  const resolved = resolveCopy(input);
  const metadata = readMetadata(resolved);
  if (!metadata) {
    return {
      adopted: false,
      state: "unadopted",
      newPath: resolved.ownedPath,
      recordPath: resolved.recordPath,
      upstream: existsSync(resolved.sourcePath) ? "changed" : "missing",
      owned: existsSync(resolved.ownedPath) ? "modified" : "missing",
    };
  }
  assertMetadata(resolved, metadata);

  const baseline = snapshotStoredTree(resolved.baselinePath, resolved.kind);
  assertBaselineMatchesMetadata(metadata, baseline);
  const upstream = trySnapshotSource(resolved);
  const owned = trySnapshotOwned(resolved);
  const upstreamState = upstream === undefined
    ? "missing"
    : upstream.fingerprint === baseline.fingerprint ? "unchanged" : "changed";
  const ownedState = owned === undefined
    ? "missing"
    : owned.fingerprint === baseline.fingerprint ? "unchanged" : "modified";
  const state: PluginOwnedCopyState = upstream === undefined
    ? "upstream-missing"
    : owned === undefined
      ? "owned-missing"
      : upstreamState === "unchanged" && ownedState === "unchanged"
        ? "clean"
        : upstreamState === "changed" && ownedState === "modified"
          ? "diverged"
          : upstreamState === "changed"
            ? "upstream-changed"
            : "owned-modified";
  return {
    adopted: true,
    state,
    newPath: resolved.ownedPath,
    recordPath: resolved.recordPath,
    upstream: upstreamState,
    owned: ownedState,
    baselineFingerprint: baseline.fingerprint,
    upstreamFingerprint: upstream?.fingerprint,
    ownedFingerprint: owned?.fingerprint,
  };
}

export function listPluginOwnedCopies(input: {
  userDir: string;
  projectDir?: string;
  scope: PluginOwnedCopyScope;
  /** Canonical current inventory; metadata paths are never used as discovery inputs. */
  components: PluginComponentRef[];
}): PluginOwnedCopyRecord[] {
  const recordRoot = scopeRecordRoot(input);
  let entries: Dirent[];
  try {
    entries = readdirSync(recordRoot, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const records: PluginOwnedCopyRecord[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const recordPath = join(recordRoot, entry.name);
    const metadataPath = join(recordPath, METADATA_FILE);
    let metadata: PluginOwnedCopyMetadata;
    try {
      metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as PluginOwnedCopyMetadata;
      assertListedMetadata(input, recordPath, metadata);
    } catch {
      continue;
    }
    const component = input.components.find((candidate) =>
      candidate.pluginId === metadata.pluginId &&
      candidate.kind === metadata.kind &&
      candidate.label === metadata.label
    );
    const inspection = (() => {
      if (!component) return inspectMissingUpstream(recordPath, metadata);
      try {
        return inspectPluginOwnedCopy({ ...input, component });
      } catch {
        // A current inventory row whose source disappeared or changed shape between discovery
        // and this read is not trusted as an upstream source. The validated owned record still
        // remains removable once the server resolves a fresh canonical component.
        return inspectMissingUpstream(recordPath, metadata);
      }
    })();
    records.push({
      componentKey: metadata.componentKey,
      pluginId: metadata.pluginId,
      kind: metadata.kind,
      label: metadata.label,
      scope: metadata.scope,
      newPath: metadata.ownedPath,
      recordPath,
      inspection,
    });
  }
  return records;
}

function buildPlan(
  input: PluginOwnedCopyInput,
  action: PluginOwnedCopyAction,
): InternalPlan {
  const resolved = resolveCopy(input);
  const metadata = readMetadata(resolved);
  if (action === "adopt") {
    if (metadata) throw new Error("This plugin component already has an owned copy.");
    if (existsSync(resolved.ownedPath)) {
      throw new Error("An unmanaged item already uses the owned copy's destination.");
    }
    if (existsSync(resolved.recordPath)) {
      throw new Error("An unmanaged ccstack record already uses this component identity.");
    }
    return planAdoptOrReset(resolved, "adopt");
  }
  if (!metadata) throw new Error("No matching ccstack-owned copy exists.");
  assertMetadata(resolved, metadata);
  const baseline = snapshotStoredTree(resolved.baselinePath, resolved.kind);
  assertBaselineMatchesMetadata(metadata, baseline);
  return action === "reset"
    ? planAdoptOrReset(resolved, "reset", baseline)
    : planRemove(resolved, baseline);
}

function planAdoptOrReset(
  resolved: ResolvedCopy,
  action: "adopt" | "reset",
  knownBaseline?: TreeSnapshot,
): InternalPlan {
  const source = snapshotSource(resolved);
  const ownedBefore = action === "reset"
    ? snapshotStoredTree(resolved.ownedPath, resolved.kind)
    : emptySnapshot();
  const baselineBefore = action === "reset"
    ? knownBaseline ?? snapshotStoredTree(resolved.baselinePath, resolved.kind)
    : emptySnapshot();
  const metadataBefore = action === "reset"
    ? readRegularFileOrUndefined(resolved.metadataPath)
    : undefined;
  const metadata = makeMetadata(resolved, source.fingerprint);
  const metadataAfter = Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`);
  const writes = [
    ...treeWrites(
      "owned",
      resolved.ownedPath,
      ownedBefore,
      source,
      resolved.kind === "commands" ? resolved.ownedPath : undefined,
    ),
    ...treeWrites("baseline", resolved.baselinePath, baselineBefore, source),
    {
      area: "metadata" as const,
      path: resolved.metadataPath,
      before: metadataBefore,
      after: metadataAfter,
      mode: 0o600,
    },
  ];
  return finishPlan(
    resolved,
    action,
    writes,
    action === "adopt"
      ? `Create an owned copy of ${resolved.input.component.label}`
      : `Reset ${resolved.input.component.label} to the current plugin version`,
    action === "reset" ? [resolved.ownedPath, resolved.baselinePath] : [],
  );
}

function planRemove(resolved: ResolvedCopy, knownBaseline?: TreeSnapshot): InternalPlan {
  const owned = snapshotStoredTree(resolved.ownedPath, resolved.kind);
  const baseline = knownBaseline ?? snapshotStoredTree(resolved.baselinePath, resolved.kind);
  const metadataBefore = readRegularFileOrUndefined(resolved.metadataPath);
  if (!metadataBefore) throw new Error("The ccstack ownership record is incomplete.");
  const writes = [
    ...treeWrites(
      "owned",
      resolved.ownedPath,
      owned,
      emptySnapshot(),
      resolved.kind === "commands" ? resolved.ownedPath : undefined,
    ),
    ...treeWrites("baseline", resolved.baselinePath, baseline, emptySnapshot()),
    {
      area: "metadata" as const,
      path: resolved.metadataPath,
      before: metadataBefore,
      after: undefined,
    },
  ];
  return finishPlan(
    resolved,
    "remove",
    writes,
    `Remove the owned copy of ${resolved.input.component.label} and restore the plugin version`,
    [resolved.ownedPath, resolved.baselinePath, resolved.recordPath],
  );
}

function finishPlan(
  resolved: ResolvedCopy,
  action: PluginOwnedCopyAction,
  writes: PlannedWrite[],
  summary: string,
  cleanupRoots: string[],
): InternalPlan {
  writes.sort((a, b) => a.path.localeCompare(b.path));
  const changes = writes
    .filter((write) => !buffersEqual(write.before, write.after))
    .map((write): PluginOwnedCopyChange => ({
      area: write.area,
      action: write.after === undefined ? "delete" : write.before === undefined ? "create" : "replace",
      path: write.path,
      ...(write.after === undefined
        ? {}
        : {
            bytes: write.after.length,
            sha256: hash(write.after),
          }),
    }));
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({
      action,
      componentKey: resolved.input.component.key,
      newPath: resolved.ownedPath,
      writes: writes.map((write) => ({
        area: write.area,
        path: write.path,
        before: write.before === undefined ? null : hash(write.before),
        after: write.after === undefined ? null : hash(write.after),
        mode: write.mode,
      })),
    }))
    .digest("hex");
  return {
    resolved,
    writes,
    cleanupRoots,
    public: {
      action,
      componentKey: resolved.input.component.key,
      newPath: resolved.ownedPath,
      recordPath: resolved.recordPath,
      summary,
      fingerprint,
      changes,
    },
  };
}

function resolveCopy(input: PluginOwnedCopyInput): ResolvedCopy {
  const { component } = input;
  if (component.kind !== "skills" && component.kind !== "commands") {
    throw new Error("Only file-backed plugin skills and commands can become owned copies.");
  }
  if (!component.sourcePath) throw new Error("This plugin component has no file-backed source.");
  if (!isAbsolute(input.userDir) || (input.projectDir !== undefined && !isAbsolute(input.projectDir))) {
    throw new Error("Scope roots must be resolved absolute paths.");
  }
  if (input.scope === "project" && !input.projectDir) {
    throw new Error("A selected project is required for a Project owned copy.");
  }
  const segments = component.label.split(":");
  if (segments.length === 0 || segments.some((part) => !SAFE_SEGMENT.test(part))) {
    throw new Error("The plugin component identity is unsafe for an owned copy.");
  }

  const installPath = resolve(component.install.installPath);
  const discoveredSourcePath = resolve(component.sourcePath);
  if (!pathInside(installPath, discoveredSourcePath)) {
    throw new Error("The plugin component source is outside its discovered install.");
  }
  assertNoSymlinkAt(installPath, discoveredSourcePath);
  const realInstall = realpathSync(installPath);
  const realDiscoveredSource = realpathSync(discoveredSourcePath);
  const realSource = component.kind === "skills"
    ? dirname(realDiscoveredSource)
    : realDiscoveredSource;
  if (!pathInside(realInstall, realSource)) {
    throw new Error("The plugin component source escapes its install through a symlink.");
  }

  const kind = component.kind;
  const sourceStat = statSync(realSource);
  if (kind === "skills") {
    if (
      basename(realDiscoveredSource) !== "SKILL.md" ||
      !statSync(realDiscoveredSource).isFile() ||
      !sourceStat.isDirectory()
    ) {
      throw new Error("A plugin skill source must resolve to a regular SKILL.md.");
    }
    const skillMarkdown = join(realSource, "SKILL.md");
    if (!existsSync(skillMarkdown) || !statSync(skillMarkdown).isFile()) {
      throw new Error("A plugin skill source must contain a regular SKILL.md.");
    }
  }
  let inlineCommandBytes: Buffer | undefined;
  if (kind === "commands") {
    if (!sourceStat.isFile()) {
      throw new Error("A plugin command source must resolve to a regular file.");
    }
    if (extname(realSource).toLowerCase() !== ".md") {
      inlineCommandBytes = materializeInlineCommand(
        realSource,
        component.pluginId.split("@")[0] ?? component.pluginId,
        component.label,
      );
    }
  }

  const nativeRoot = input.scope === "user"
    ? input.userDir
    : join(input.projectDir!, ".claude");
  const ownedPath = kind === "skills"
    ? join(nativeRoot, "skills", component.label)
    : join(nativeRoot, "commands", ...segments.slice(0, -1), `${segments.at(-1)}.md`);
  const recordsRoot = scopeRecordRoot(input);
  const recordId = createHash("sha256")
    .update([component.pluginId, kind, component.label].join("\0"))
    .digest("hex")
    .slice(0, 24);
  const recordPath = join(recordsRoot, recordId);
  return {
    input,
    kind,
    sourcePath: realSource,
    installPath: realInstall,
    sourceRelativePath: inlineCommandBytes
      ? `${relative(realInstall, realSource)}#commands:${component.label}`
      : relative(realInstall, realSource),
    ownedPath,
    recordPath,
    baselinePath: join(recordPath, BASELINE_DIR),
    metadataPath: join(recordPath, METADATA_FILE),
    inlineCommandBytes,
  };
}

function snapshotSource(resolved: ResolvedCopy): TreeSnapshot {
  return resolved.inlineCommandBytes
    ? snapshotBuffer(resolved.inlineCommandBytes)
    : resolved.kind === "skills"
    ? qualifySkillSnapshot(
        snapshotDirectory(resolved.sourcePath),
        resolved.input.component.label,
      )
    : snapshotSingleFile(resolved.sourcePath);
}

function snapshotBuffer(bytes: Buffer): TreeSnapshot {
  assertFileCaps(bytes.length, 1);
  return makeSnapshot([{
    relativePath: "",
    bytes,
    mode: 0o644,
    sha256: hash(bytes),
  }]);
}

function materializeInlineCommand(
  manifestPath: string,
  pluginName: string,
  expectedLabel: string,
): Buffer {
  if (basename(manifestPath) !== "plugin.json") {
    throw new Error("A non-Markdown plugin command source must be an inline plugin manifest command.");
  }
  let manifest: Record<string, unknown>;
  try {
    const value = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
    manifest = value as Record<string, unknown>;
  } catch {
    throw new Error("The inline plugin command manifest is invalid.");
  }
  const declaration = manifest.commands;
  const entries = Array.isArray(declaration)
    ? declaration
    : declaration === undefined ? [] : [declaration];
  let inlineIndex = 0;
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const command = entry as Record<string, unknown>;
    if (typeof command.content !== "string") continue;
    inlineIndex += 1;
    const name = typeof command.name === "string" && command.name.trim()
      ? command.name.trim()
      : `inline-command-${inlineIndex}`;
    if (`${pluginName}:${name}` !== expectedLabel) continue;
    return Buffer.from(inlineCommandMarkdown(command));
  }
  throw new Error("That inline plugin command is no longer present in the manifest.");
}

function inlineCommandMarkdown(command: Record<string, unknown>): string {
  const content = command.content as string;
  const metadata = Object.fromEntries(
    Object.entries(command).filter(([key]) =>
      key !== "name" && key !== "content" && key !== "source"
    ),
  );
  if (Object.keys(metadata).length === 0) return content;
  const parsed = parseFrontmatter(content);
  if (parsed.hasFrontmatter && parsed.frontmatterDoc) {
    for (const [key, value] of Object.entries(metadata)) parsed.frontmatterDoc.set(key, value);
    return reserialize(parsed, content, { mutated: true });
  }
  if (!parsed.missingFrontmatter) {
    throw new Error("An inline plugin command with malformed frontmatter cannot become an owned copy.");
  }
  const lineEnding = parsed.lineEnding;
  const yaml = stringifyYaml(metadata).trimEnd().replaceAll("\n", lineEnding);
  return `---${lineEnding}${yaml}${lineEnding}---${lineEnding}${lineEnding}${content}`;
}

function trySnapshotSource(resolved: ResolvedCopy): TreeSnapshot | undefined {
  try {
    return snapshotSource(resolved);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function trySnapshotOwned(resolved: ResolvedCopy): TreeSnapshot | undefined {
  try {
    return snapshotStoredTree(resolved.ownedPath, resolved.kind);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function snapshotStoredTree(path: string, kind: "skills" | "commands"): TreeSnapshot {
  return kind === "skills" ? snapshotDirectory(path) : snapshotSingleFile(path);
}

function snapshotSingleFile(path: string): TreeSnapshot {
  const stats = lstatSync(path);
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error("Plugin owned-copy files must be regular files, never symlinks.");
  }
  const bytes = readFileSync(path);
  assertFileCaps(bytes.length, 1);
  return makeSnapshot([{
    relativePath: "",
    bytes,
    mode: stats.mode & 0o777,
    sha256: hash(bytes),
  }]);
}

function snapshotDirectory(root: string): TreeSnapshot {
  const rootStat = lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Plugin owned-copy directories must be regular directories, never symlinks.");
  }
  const files: SnapshotFile[] = [];
  let totalBytes = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH) throw new Error(`Plugin component exceeds the ${MAX_DEPTH}-level depth cap.`);
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("Plugin components containing symlinks cannot become owned copies.");
      }
      if (entry.isDirectory()) {
        walk(path, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error("Plugin components may contain regular files and directories only.");
      }
      if (files.length >= MAX_FILES) {
        throw new Error(`Plugin component exceeds the ${MAX_FILES}-file cap.`);
      }
      const stats = statSync(path);
      const bytes = readFileSync(path);
      totalBytes += bytes.length;
      assertFileCaps(bytes.length, files.length + 1, totalBytes);
      const relativePath = relative(root, path);
      if (!relativePath || !pathInside(root, path)) {
        throw new Error("Plugin component traversal was rejected.");
      }
      files.push({
        relativePath,
        bytes,
        mode: stats.mode & 0o777,
        sha256: hash(bytes),
      });
    }
  };
  walk(root, 0);
  return makeSnapshot(files);
}

function makeSnapshot(files: SnapshotFile[]): TreeSnapshot {
  const ordered = [...files].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return {
    files: ordered,
    totalBytes: ordered.reduce((sum, file) => sum + file.bytes.length, 0),
    fingerprint: createHash("sha256")
      .update(JSON.stringify(ordered.map((file) => ({
        path: file.relativePath,
        sha256: file.sha256,
        mode: file.mode,
      }))))
      .digest("hex"),
  };
}

function qualifySkillSnapshot(snapshot: TreeSnapshot, qualifiedName: string): TreeSnapshot {
  const files = snapshot.files.map((file) => {
    if (file.relativePath !== "SKILL.md") return file;
    const original = file.bytes.toString("utf8");
    const parsed = parseFrontmatter(original);
    let text: string;
    if (parsed.hasFrontmatter && parsed.frontmatterDoc) {
      parsed.frontmatterDoc.set("name", qualifiedName);
      text = reserialize(parsed, original, { mutated: true });
    } else if (parsed.missingFrontmatter) {
      const lineEnding = parsed.lineEnding;
      text = `---${lineEnding}name: ${JSON.stringify(qualifiedName)}${lineEnding}---${lineEnding}${lineEnding}${original}`;
    } else {
      throw new Error("A plugin skill with malformed frontmatter cannot become an owned copy.");
    }
    const bytes = Buffer.from(text);
    assertFileCaps(bytes.length, snapshot.files.length, snapshot.totalBytes - file.bytes.length + bytes.length);
    return {
      ...file,
      bytes,
      sha256: hash(bytes),
    };
  });
  return makeSnapshot(files);
}

function emptySnapshot(): TreeSnapshot {
  return makeSnapshot([]);
}

function treeWrites(
  area: "owned" | "baseline",
  root: string,
  before: TreeSnapshot,
  after: TreeSnapshot,
  singleFilePath?: string,
): PlannedWrite[] {
  const beforeByPath = new Map(before.files.map((file) => [file.relativePath, file]));
  const afterByPath = new Map(after.files.map((file) => [file.relativePath, file]));
  const paths = [...new Set([...beforeByPath.keys(), ...afterByPath.keys()])].sort();
  return paths.map((relativePath) => {
    const oldFile = beforeByPath.get(relativePath);
    const newFile = afterByPath.get(relativePath);
    const path = singleFilePath ?? join(root, relativePath);
    return {
      area,
      path,
      before: oldFile?.bytes,
      after: newFile?.bytes,
      mode: newFile?.mode,
    };
  });
}

function makeMetadata(
  resolved: ResolvedCopy,
  baselineFingerprint: string,
): PluginOwnedCopyMetadata {
  return {
    version: 1,
    pluginId: resolved.input.component.pluginId,
    componentKey: resolved.input.component.key,
    kind: resolved.kind,
    label: resolved.input.component.label,
    scope: resolved.input.scope,
    sourceRelativePath: resolved.sourceRelativePath,
    installVersion: resolved.input.component.install.version,
    ownedPath: resolved.ownedPath,
    baselineFingerprint,
  };
}

function scopeRecordRoot(input: {
  userDir: string;
  projectDir?: string;
  scope: PluginOwnedCopyScope;
}): string {
  if (!isAbsolute(input.userDir) || (input.projectDir !== undefined && !isAbsolute(input.projectDir))) {
    throw new Error("Scope roots must be resolved absolute paths.");
  }
  if (input.scope === "project" && !input.projectDir) {
    throw new Error("A selected project is required for a Project owned copy.");
  }
  return input.scope === "user"
    ? join(input.userDir, ".ccstack", "plugin-owned-copies")
    : join(input.projectDir!, ".ccstack", "plugin-owned-copies");
}

function readMetadata(resolved: ResolvedCopy): PluginOwnedCopyMetadata | undefined {
  try {
    const metadata = JSON.parse(readFileSync(resolved.metadataPath, "utf8")) as PluginOwnedCopyMetadata;
    return metadata;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new Error("The ccstack plugin owned-copy metadata is invalid.", { cause: error });
  }
}

function assertMetadata(resolved: ResolvedCopy, metadata: PluginOwnedCopyMetadata): void {
  const expected = makeMetadata(resolved, metadata.baselineFingerprint);
  if (
    metadata.version !== 1 ||
    metadata.pluginId !== expected.pluginId ||
    metadata.kind !== expected.kind ||
    metadata.label !== expected.label ||
    metadata.scope !== expected.scope ||
    metadata.ownedPath !== expected.ownedPath ||
    metadata.sourceRelativePath !== expected.sourceRelativePath ||
    typeof metadata.baselineFingerprint !== "string"
  ) {
    throw new Error("The ccstack ownership record does not match this discovered component.");
  }
  if (!pathInside(resolved.recordPath, resolved.metadataPath) ||
    !pathInside(resolved.recordPath, resolved.baselinePath)) {
    throw new Error("The ccstack ownership record escapes its managed directory.");
  }
}

function assertBaselineMatchesMetadata(
  metadata: PluginOwnedCopyMetadata,
  baseline: TreeSnapshot,
): void {
  if (metadata.baselineFingerprint !== baseline.fingerprint) {
    throw new Error("The ccstack upstream baseline no longer matches its ownership record.");
  }
}

function assertListedMetadata(
  input: {
    userDir: string;
    projectDir?: string;
    scope: PluginOwnedCopyScope;
  },
  recordPath: string,
  metadata: PluginOwnedCopyMetadata,
): void {
  if (
    metadata.version !== 1 ||
    (metadata.kind !== "skills" && metadata.kind !== "commands") ||
    metadata.scope !== input.scope ||
    typeof metadata.pluginId !== "string" ||
    typeof metadata.componentKey !== "string" ||
    typeof metadata.label !== "string" ||
    typeof metadata.baselineFingerprint !== "string"
  ) {
    throw new Error("Invalid plugin owned-copy metadata.");
  }
  const segments = metadata.label.split(":");
  if (segments.length === 0 || segments.some((part) => !SAFE_SEGMENT.test(part))) {
    throw new Error("Unsafe plugin owned-copy identity.");
  }
  const expectedRecordId = createHash("sha256")
    .update([metadata.pluginId, metadata.kind, metadata.label].join("\0"))
    .digest("hex")
    .slice(0, 24);
  if (basename(recordPath) !== expectedRecordId) throw new Error("Mismatched plugin owned-copy record.");
  const nativeRoot = input.scope === "user"
    ? input.userDir
    : join(input.projectDir!, ".claude");
  const expectedOwnedPath = metadata.kind === "skills"
    ? join(nativeRoot, "skills", metadata.label)
    : join(nativeRoot, "commands", ...segments.slice(0, -1), `${segments.at(-1)}.md`);
  if (metadata.ownedPath !== expectedOwnedPath) throw new Error("Unsafe plugin owned-copy destination.");
  const baseline = snapshotStoredTree(
    join(recordPath, BASELINE_DIR),
    metadata.kind,
  );
  assertBaselineMatchesMetadata(metadata, baseline);
}

function inspectMissingUpstream(
  recordPath: string,
  metadata: PluginOwnedCopyMetadata,
): PluginOwnedCopyInspection {
  const baseline = snapshotStoredTree(join(recordPath, BASELINE_DIR), metadata.kind);
  const owned = (() => {
    try {
      return snapshotStoredTree(metadata.ownedPath, metadata.kind);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  })();
  return {
    adopted: true,
    state: "upstream-missing",
    newPath: metadata.ownedPath,
    recordPath,
    upstream: "missing",
    owned: owned === undefined
      ? "missing"
      : owned.fingerprint === baseline.fingerprint ? "unchanged" : "modified",
    baselineFingerprint: baseline.fingerprint,
    ownedFingerprint: owned?.fingerprint,
  };
}

function assertNoSymlinkAt(root: string, target: string): void {
  const relativePath = relative(resolve(root), resolve(target));
  if (relativePath === "" || relativePath === ".") return;
  let cursor = resolve(root);
  for (const segment of relativePath.split(sep)) {
    cursor = join(cursor, segment);
    if (lstatSync(cursor).isSymbolicLink()) {
      throw new Error("Plugin component sources may not traverse symlinks.");
    }
  }
}

function assertWritePath(resolved: ResolvedCopy, write: PlannedWrite): void {
  const allowed = write.area === "owned" ? resolved.ownedPath : resolved.recordPath;
  const pathAllowed = resolved.kind === "commands" && write.area === "owned"
    ? resolve(write.path) === resolve(resolved.ownedPath)
    : pathInside(allowed, write.path);
  if (!pathAllowed) throw new Error("Refusing a plugin owned-copy write outside managed roots.");
}

function assertCleanupRoot(resolved: ResolvedCopy, root: string): void {
  const allowed = resolve(root) === resolve(resolved.ownedPath) ||
    pathInside(resolved.recordPath, root) ||
    resolve(root) === resolve(resolved.recordPath);
  if (!allowed) throw new Error("Refusing plugin owned-copy cleanup outside managed roots.");
}

function assertFileCaps(size: number, count: number, total = size): void {
  if (size > MAX_FILE_BYTES) {
    throw new Error(`Plugin component file exceeds the ${MAX_FILE_BYTES}-byte cap.`);
  }
  if (count > MAX_FILES) throw new Error(`Plugin component exceeds the ${MAX_FILES}-file cap.`);
  if (total > MAX_TOTAL_BYTES) {
    throw new Error(`Plugin component exceeds the ${MAX_TOTAL_BYTES}-byte total cap.`);
  }
}

function pathInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function readRegularFileOrUndefined(path: string): Buffer | undefined {
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw new Error("A managed plugin copy path is no longer a regular file.");
    }
    return readFileSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function writeFileAtomic(path: string, bytes: Buffer | undefined, mode?: number): void {
  if (bytes === undefined) {
    try {
      unlinkSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  const temp = join(dirname(path), `.${basename(path)}.ccstack-tmp-${process.pid}-${Date.now()}`);
  const fd = openSync(temp, "wx", mode ?? 0o600);
  try {
    writeSync(fd, bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (mode !== undefined) chmodSync(temp, mode & 0o777);
  renameSync(temp, path);
}

function removeEmptyDirectories(root: string): void {
  if (!existsSync(root)) return;
  const stat = lstatSync(root);
  if (stat.isSymbolicLink() || !stat.isDirectory()) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      removeEmptyDirectories(join(root, entry.name));
    }
  }
  if (readdirSync(root).length === 0) rmdirSync(root);
}

function buffersEqual(left: Buffer | undefined, right: Buffer | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.equals(right);
}

function hash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function safeOwnedPathHint(input: PluginOwnedCopyInput): string {
  try {
    return resolveCopy(input).ownedPath;
  } catch {
    return "";
  }
}
