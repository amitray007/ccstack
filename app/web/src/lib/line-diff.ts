export type DiffLine =
  | {
      kind: "context" | "added" | "removed";
      text: string;
      oldLine?: number;
      newLine?: number;
    }
  | {
      kind: "separator";
      text: "…";
    };

type RawDiffLine = Exclude<DiffLine, { kind: "separator" }>;

const MAX_LCS_CELLS = 500_000;

export function buildLineDiff(before?: string, after?: string, contextLines = 3): DiffLine[] {
  const oldLines = toLines(before);
  const newLines = toLines(after);
  const rows = oldLines.length * newLines.length <= MAX_LCS_CELLS
    ? buildLcsDiff(oldLines, newLines)
    : buildLargeDiff(oldLines, newLines);

  return compactContext(rows, Math.max(0, contextLines));
}

function toLines(value?: string): string[] {
  if (value === undefined || value === "") return [];

  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

function buildLcsDiff(oldLines: string[], newLines: string[]): RawDiffLine[] {
  const width = newLines.length + 1;
  const table = new Uint32Array((oldLines.length + 1) * width);

  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex -= 1) {
      const cell = oldIndex * width + newIndex;
      table[cell] = oldLines[oldIndex] === newLines[newIndex]
        ? (table[(oldIndex + 1) * width + newIndex + 1] ?? 0) + 1
        : Math.max(
            table[(oldIndex + 1) * width + newIndex] ?? 0,
            table[oldIndex * width + newIndex + 1] ?? 0,
          );
    }
  }

  const rows: RawDiffLine[] = [];
  let oldIndex = 0;
  let newIndex = 0;

  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    if (
      oldIndex < oldLines.length
      && newIndex < newLines.length
      && oldLines[oldIndex] === newLines[newIndex]
    ) {
      rows.push({
        kind: "context",
        text: oldLines[oldIndex]!,
        oldLine: oldIndex + 1,
        newLine: newIndex + 1,
      });
      oldIndex += 1;
      newIndex += 1;
      continue;
    }

    const removingPreserves = oldIndex < oldLines.length
      ? (table[(oldIndex + 1) * width + newIndex] ?? 0)
      : -1;
    const addingPreserves = newIndex < newLines.length
      ? (table[oldIndex * width + newIndex + 1] ?? 0)
      : -1;

    if (oldIndex < oldLines.length && removingPreserves >= addingPreserves) {
      rows.push({ kind: "removed", text: oldLines[oldIndex]!, oldLine: oldIndex + 1 });
      oldIndex += 1;
    } else if (newIndex < newLines.length) {
      rows.push({ kind: "added", text: newLines[newIndex]!, newLine: newIndex + 1 });
      newIndex += 1;
    }
  }

  return rows;
}

function buildLargeDiff(oldLines: string[], newLines: string[]): RawDiffLine[] {
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix
    && suffix < newLines.length - prefix
    && oldLines[oldLines.length - suffix - 1] === newLines[newLines.length - suffix - 1]
  ) {
    suffix += 1;
  }

  const rows: RawDiffLine[] = [];
  for (let index = 0; index < prefix; index += 1) {
    rows.push({ kind: "context", text: oldLines[index]!, oldLine: index + 1, newLine: index + 1 });
  }
  for (let index = prefix; index < oldLines.length - suffix; index += 1) {
    rows.push({ kind: "removed", text: oldLines[index]!, oldLine: index + 1 });
  }
  for (let index = prefix; index < newLines.length - suffix; index += 1) {
    rows.push({ kind: "added", text: newLines[index]!, newLine: index + 1 });
  }
  for (let offset = suffix; offset > 0; offset -= 1) {
    const oldIndex = oldLines.length - offset;
    const newIndex = newLines.length - offset;
    rows.push({
      kind: "context",
      text: oldLines[oldIndex]!,
      oldLine: oldIndex + 1,
      newLine: newIndex + 1,
    });
  }
  return rows;
}

function compactContext(rows: RawDiffLine[], contextLines: number): DiffLine[] {
  const changedIndexes = rows
    .map((row, index) => row.kind === "context" ? -1 : index)
    .filter((index) => index >= 0);

  if (changedIndexes.length === 0) return rows;

  const visible = new Set<number>();
  for (const index of changedIndexes) {
    const start = Math.max(0, index - contextLines);
    const end = Math.min(rows.length - 1, index + contextLines);
    for (let candidate = start; candidate <= end; candidate += 1) visible.add(candidate);
  }

  const result: DiffLine[] = [];
  let skipped = false;
  for (let index = 0; index < rows.length; index += 1) {
    if (!visible.has(index)) {
      skipped = true;
      continue;
    }
    if (skipped) {
      result.push({ kind: "separator", text: "…" });
      skipped = false;
    }
    result.push(rows[index]!);
  }
  if (skipped) result.push({ kind: "separator", text: "…" });
  return result;
}
