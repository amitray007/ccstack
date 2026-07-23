import type { ComponentPropsWithoutRef, ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { ImageOff } from "lucide-react";
import { parseMarkdownPreviewDocument } from "../../lib/markdown-preview-doc";
import type { MarkdownPreviewFrontmatter } from "../../lib/markdown-preview-doc";

export function MarkdownPreview({
  content,
  documentName,
  inert = false,
}: {
  content: string;
  documentName: string;
  inert?: boolean;
}) {
  const document = parseMarkdownPreviewDocument(content);

  return (
    <div className="markdown-preview-shell mx-auto w-full max-w-[760px] px-7 py-7 max-[520px]:px-5 max-[520px]:py-5">
      {document.frontmatter ? <FrontmatterPreview frontmatter={document.frontmatter} /> : null}
      {document.body.trim().length > 0 ? (
        <article className="markdown-preview" aria-label={`${documentName} rendered Markdown`}>
          <Markdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeSanitize]}
            skipHtml
            components={{
              a: inert ? InertPreviewLink : PreviewLink,
              img: PreviewImage,
              table: PreviewTable,
            }}
          >
            {document.body}
          </Markdown>
        </article>
      ) : (
        <div className="py-8 text-center text-xs text-text-faint">No Markdown body.</div>
      )}
    </div>
  );
}

function InertPreviewLink({ href, children }: ComponentPropsWithoutRef<"a">) {
  return <span className="text-text underline decoration-border-strong underline-offset-2" title={href}>
    {children}
  </span>;
}

function FrontmatterPreview({
  frontmatter,
}: {
  frontmatter: MarkdownPreviewFrontmatter;
}) {
  return (
    <section className="mb-7 overflow-hidden rounded-panel border border-border-subtle bg-bg-raised" aria-label="Frontmatter">
      <div className="border-b border-border-subtle px-4 py-2 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
        Frontmatter
      </div>
      {frontmatter.error ? (
        <div className="px-4 py-3">
          <p className="mb-2 text-xs text-danger">{frontmatter.error}</p>
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-text-muted">{frontmatter.raw}</pre>
        </div>
      ) : (
        <dl className="divide-y divide-border-subtle">
          {frontmatter.entries.map(([key, value]) => (
            <div key={key} className="grid grid-cols-[minmax(92px,0.28fr)_minmax(0,1fr)] gap-4 px-4 py-2.5 max-[440px]:grid-cols-1 max-[440px]:gap-1">
              <dt className="font-mono text-[11px] text-text-faint">{key}</dt>
              <dd className="min-w-0 text-xs leading-5 text-text-muted"><FrontmatterValue value={value} /></dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function FrontmatterValue({ value }: { value: unknown }) {
  if (value === null) return <span className="font-mono text-text-faint">null</span>;
  if (typeof value === "string") return <span className="whitespace-pre-wrap break-words text-text">{value || "—"}</span>;
  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="font-mono text-text">{String(value)}</span>;
  }
  if (Array.isArray(value) && value.every(isScalar)) {
    return (
      <span className="flex flex-wrap gap-1.5">
        {value.map((entry, index) => (
          <span key={`${String(entry)}:${index}`} className="rounded-control border border-border px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
            {String(entry)}
          </span>
        ))}
      </span>
    );
  }
  return (
    <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-control bg-bg-app px-2.5 py-2 font-mono text-[11px] leading-4 text-text-muted">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function PreviewLink({ href, children, ...props }: ComponentPropsWithoutRef<"a">) {
  const external = typeof href === "string" && /^(https?:|mailto:)/i.test(href);
  return (
    <a {...props} href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer noopener" : undefined}>
      {children}
    </a>
  );
}

function PreviewImage({ alt, src }: ComponentPropsWithoutRef<"img">) {
  return (
    <span className="my-3 flex items-center gap-2 rounded-control border border-border-subtle bg-bg-raised px-3 py-2 text-xs text-text-faint" title={src}>
      <ImageOff size={14} aria-hidden="true" />
      <span className="min-w-0 truncate">Image{alt ? `: ${alt}` : ""}</span>
    </span>
  );
}

function PreviewTable({ children }: { children?: ReactNode }) {
  return <div className="markdown-preview-table"><table>{children}</table></div>;
}
