import { parseDocument } from "yaml";
import { analyzeFrontmatter } from "./skill-editor-doc";

export interface MarkdownPreviewFrontmatter {
  raw: string;
  entries: Array<[string, unknown]>;
  error: string | null;
}

export interface MarkdownPreviewDocument {
  body: string;
  frontmatter: MarkdownPreviewFrontmatter | null;
}

/**
 * Split the current in-memory editor document into display-only frontmatter and Markdown body.
 * This never serializes or mutates the source: the editor remains the only owner of file bytes.
 */
export function parseMarkdownPreviewDocument(content: string): MarkdownPreviewDocument {
  const extent = analyzeFrontmatter(content);
  if (!extent.hasFrontmatter) return { body: content, frontmatter: null };

  const lines = content.split("\n");
  const raw = lines.slice(extent.startLine, extent.endLine).join("\n");
  const body = lines.slice(extent.endLine + 1).join("\n");

  try {
    const document = parseDocument(raw);
    if (document.errors.length > 0) {
      return {
        body,
        frontmatter: { raw, entries: [], error: document.errors[0]?.message ?? "Invalid YAML frontmatter." },
      };
    }
    const parsed = document.toJS({ maxAliasCount: 100 }) as unknown;
    const entries = isPlainRecord(parsed) ? Object.entries(parsed) : [];
    return {
      body,
      frontmatter: {
        raw,
        entries,
        error: entries.length === 0 && raw.trim().length > 0 ? "Frontmatter is not a key/value map." : null,
      },
    };
  } catch (error) {
    return {
      body,
      frontmatter: {
        raw,
        entries: [],
        error: error instanceof Error ? error.message : "Invalid YAML frontmatter.",
      },
    };
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
