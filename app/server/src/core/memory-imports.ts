import {
  readFileSync,
  realpathSync,
} from "node:fs";
import {
  dirname,
  isAbsolute,
  join,
  resolve,
} from "node:path";

export const MEMORY_IMPORT_MAX_DEPTH = 4;

export type MemoryImportStatus =
  | "expanded"
  | "external-unapproved"
  | "missing"
  | "unreadable"
  | "cycle"
  | "depth-limit";

export type MemoryImportDiagnosticCode = Exclude<MemoryImportStatus, "expanded">;

export interface MemoryImportRecord {
  sourcePath: string;
  raw: string;
  requestedPath: string;
  targetPath: string;
  depth: number;
  status: MemoryImportStatus;
  external?: boolean;
}

export interface MemoryImportDiagnostic {
  code: MemoryImportDiagnosticCode;
  message: string;
  sourcePath: string;
  raw: string;
  requestedPath: string;
  targetPath: string;
  depth: number;
}

export interface MemoryImportResult {
  /** Unmodified contents of the root file. */
  source: string;
  /** Root contents after all resolvable imports have been expanded. */
  expanded: string;
  imports: MemoryImportRecord[];
  diagnostics: MemoryImportDiagnostic[];
}

export interface ResolveMemoryImportsInput {
  /** The root Markdown file. Imports in it are one hop deep. */
  path: string;
  /** Injected home directory used only for paths beginning with `~/`. */
  homeDir: string;
  /** Defaults to Claude Code's documented four-hop limit. */
  maxDepth?: number;
  /** Project boundary used to identify imports that need Claude's one-time approval. */
  projectRoot?: string;
  /** When false, external imports are recorded but deliberately not read or expanded. */
  externalImportsApproved?: boolean;
}

interface ImportToken {
  start: number;
  end: number;
  token: string;
  requestedPath: string;
}

/**
 * Expands Markdown `@path` imports depth-first.
 *
 * Failed imports remain unchanged in the returned content. Callers may provide
 * a project boundary and Claude's read-only approval state to keep unapproved
 * external imports visible without reading or expanding them.
 */
export function resolveMemoryImports(
  input: ResolveMemoryImportsInput,
): MemoryImportResult {
  const imports: MemoryImportRecord[] = [];
  const diagnostics: MemoryImportDiagnostic[] = [];
  const maxDepth = input.maxDepth ?? MEMORY_IMPORT_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new Error("maxDepth must be a non-negative integer.");
  }

  const rootPath = resolve(input.path);
  const rootRead = readMarkdownFile(rootPath);
  if (!rootRead.ok) {
    diagnostics.push({
      code: rootRead.code,
      message: rootRead.code === "missing"
        ? `Memory file does not exist: ${rootPath}`
        : `Memory file could not be read: ${rootPath}`,
      sourcePath: rootPath,
      raw: "",
      requestedPath: input.path,
      targetPath: rootPath,
      depth: 0,
    });
    return { source: "", expanded: "", imports, diagnostics };
  }

  const activeRealPaths = new Set<string>([rootRead.realPath]);
  const expanded = expandContent(
    rootRead.content,
    rootPath,
    0,
    input.homeDir,
    maxDepth,
    activeRealPaths,
    imports,
    diagnostics,
    input.projectRoot,
    input.externalImportsApproved,
  );
  return { source: rootRead.content, expanded, imports, diagnostics };
}

function expandContent(
  content: string,
  sourcePath: string,
  depth: number,
  homeDir: string,
  maxDepth: number,
  activeRealPaths: Set<string>,
  imports: MemoryImportRecord[],
  diagnostics: MemoryImportDiagnostic[],
  projectRoot?: string,
  externalImportsApproved?: boolean,
): string {
  const tokens = findImportTokens(content);
  if (tokens.length === 0) return content;

  let expanded = "";
  let cursor = 0;
  for (const token of tokens) {
    expanded += content.slice(cursor, token.start);
    const importedDepth = depth + 1;
    const resolvedPath = resolveImportPath(
      token.requestedPath,
      sourcePath,
      homeDir,
    );
    const baseRecord = {
      sourcePath,
      raw: token.token,
      requestedPath: token.requestedPath,
      targetPath: resolvedPath,
      depth: importedDepth,
      ...(isExternalImport(resolvedPath, projectRoot) ? { external: true } : {}),
    };

    if (baseRecord.external && externalImportsApproved === false) {
      imports.push({ ...baseRecord, status: "external-unapproved" });
      diagnostics.push({
        ...baseRecord,
        code: "external-unapproved",
        message: `External import is not loaded because this project has not approved it: ${token.token}`,
      });
      expanded += token.token;
      cursor = token.end;
      continue;
    }

    if (importedDepth > maxDepth) {
      const record: MemoryImportRecord = {
        ...baseRecord,
        status: "depth-limit",
      };
      imports.push(record);
      diagnostics.push({
        ...baseRecord,
        code: "depth-limit",
        message: `Import exceeds the ${maxDepth}-hop limit: ${token.token}`,
      });
      expanded += token.token;
      cursor = token.end;
      continue;
    }

    const read = readMarkdownFile(resolvedPath);
    if (!read.ok) {
      const record: MemoryImportRecord = {
        ...baseRecord,
        status: read.code,
      };
      imports.push(record);
      diagnostics.push({
        ...baseRecord,
        code: read.code,
        message: read.code === "missing"
          ? `Imported file does not exist: ${resolvedPath}`
          : `Imported file could not be read: ${resolvedPath}`,
      });
      expanded += token.token;
      cursor = token.end;
      continue;
    }

    if (activeRealPaths.has(read.realPath)) {
      const record: MemoryImportRecord = {
        ...baseRecord,
        status: "cycle",
      };
      imports.push(record);
      diagnostics.push({
        ...baseRecord,
        code: "cycle",
        message: `Import cycle detected at ${resolvedPath}`,
      });
      expanded += token.token;
      cursor = token.end;
      continue;
    }

    imports.push({ ...baseRecord, status: "expanded" });
    activeRealPaths.add(read.realPath);
    try {
      expanded += expandContent(
        read.content,
        resolvedPath,
        importedDepth,
        homeDir,
        maxDepth,
        activeRealPaths,
        imports,
        diagnostics,
        projectRoot,
        externalImportsApproved,
      );
    } finally {
      activeRealPaths.delete(read.realPath);
    }
    cursor = token.end;
  }
  return expanded + content.slice(cursor);
}

function isExternalImport(targetPath: string, projectRoot?: string) {
  if (!projectRoot) return false;
  const root = resolve(projectRoot);
  const target = resolve(targetPath);
  return target !== root && !target.startsWith(`${root}/`);
}

function resolveImportPath(
  requestedPath: string,
  sourcePath: string,
  homeDir: string,
): string {
  if (requestedPath.startsWith("~/")) {
    return resolve(join(homeDir, requestedPath.slice(2)));
  }
  if (isAbsolute(requestedPath)) return resolve(requestedPath);
  return resolve(dirname(sourcePath), requestedPath);
}

function readMarkdownFile(path: string):
  | { ok: true; content: string; realPath: string }
  | { ok: false; code: "missing" | "unreadable" } {
  let realPath: string;
  try {
    realPath = realpathSync(path);
  } catch (error) {
    return {
      ok: false,
      code: isMissingFileError(error) ? "missing" : "unreadable",
    };
  }
  try {
    return {
      ok: true,
      content: readFileSync(realPath, "utf8"),
      realPath,
    };
  } catch (error) {
    return {
      ok: false,
      code: isMissingFileError(error) ? "missing" : "unreadable",
    };
  }
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error
    && "code" in error
    && (error.code === "ENOENT" || error.code === "ENOTDIR");
}

/**
 * Locates imports while tracking CommonMark-style fenced code blocks and
 * matching-length backtick code spans. The returned offsets address `content`.
 */
function findImportTokens(content: string): ImportToken[] {
  const codeFences: Array<{ start: number; end: number }> = [];
  let offset = 0;
  let fence: {
    marker: "`" | "~";
    length: number;
    start: number;
  } | undefined;

  while (offset < content.length) {
    const lineEnd = content.indexOf("\n", offset);
    const end = lineEnd === -1 ? content.length : lineEnd + 1;
    const line = content.slice(offset, end);
    const fenceRun = fencedCodeRun(line);

    if (fence) {
      if (fenceRun
        && fenceRun.marker === fence.marker
        && fenceRun.length >= fence.length
        && fenceRun.remainder.trim().length === 0) {
        codeFences.push({ start: fence.start, end });
        fence = undefined;
      }
    } else if (fenceRun) {
      fence = {
        marker: fenceRun.marker,
        length: fenceRun.length,
        start: offset,
      };
    }
    offset = end;
  }
  if (fence) codeFences.push({ start: fence.start, end: content.length });

  const tokens: ImportToken[] = [];
  let segmentStart = 0;
  for (const codeFence of codeFences) {
    tokens.push(...findSegmentImportTokens(
      content.slice(segmentStart, codeFence.start),
      segmentStart,
    ));
    segmentStart = codeFence.end;
  }
  tokens.push(...findSegmentImportTokens(content.slice(segmentStart), segmentStart));
  return tokens;
}

function fencedCodeRun(line: string): {
  marker: "`" | "~";
  length: number;
  remainder: string;
} | undefined {
  const match = /^(?: {0,3})(`{3,}|~{3,})(.*?)(?:\r?\n)?$/.exec(line);
  const run = match?.[1];
  if (!run) return undefined;
  return {
    marker: run[0] as "`" | "~",
    length: run.length,
    remainder: match[2] ?? "",
  };
}

function findSegmentImportTokens(
  segment: string,
  segmentOffset: number,
): ImportToken[] {
  const tokens: ImportToken[] = [];
  let index = 0;
  while (index < segment.length) {
    if (segment[index] === "`") {
      const runLength = repeatedCharacterLength(segment, index, "`");
      const closing = findClosingBacktickRun(
        segment,
        index + runLength,
        runLength,
      );
      index = closing === -1 ? index + runLength : closing + runLength;
      continue;
    }
    if (segment[index] !== "@") {
      index += 1;
      continue;
    }
    if (isEmailLocalCharacter(segment[index - 1])) {
      index += 1;
      continue;
    }

    const pathStart = index + 1;
    let pathEnd = pathStart;
    while (
      pathEnd < segment.length
      && isImportPathCharacter(segment[pathEnd])
    ) {
      pathEnd += 1;
    }
    if (pathEnd === pathStart) {
      index += 1;
      continue;
    }

    while (
      pathEnd > pathStart
      && segment[pathEnd - 1] === "."
      && segment[pathEnd - 2] !== "."
    ) {
      pathEnd -= 1;
    }
    const requestedPath = segment.slice(pathStart, pathEnd);
    tokens.push({
      start: segmentOffset + index,
      end: segmentOffset + pathEnd,
      token: segment.slice(index, pathEnd),
      requestedPath,
    });
    index = pathEnd;
  }
  return tokens;
}

function repeatedCharacterLength(
  value: string,
  start: number,
  character: string,
): number {
  let end = start;
  while (value[end] === character) end += 1;
  return end - start;
}

function findClosingBacktickRun(
  line: string,
  start: number,
  length: number,
): number {
  let index = start;
  while (index < line.length) {
    if (line[index] !== "`") {
      index += 1;
      continue;
    }
    const candidateLength = repeatedCharacterLength(line, index, "`");
    if (candidateLength === length) return index;
    index += candidateLength;
  }
  return -1;
}

function isEmailLocalCharacter(value: string | undefined): boolean {
  return value !== undefined && /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]/.test(value);
}

function isImportPathCharacter(value: string | undefined): boolean {
  return value !== undefined && /[A-Za-z0-9_~./+\\:-]/.test(value);
}
