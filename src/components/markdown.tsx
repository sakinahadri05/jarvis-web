"use client";

import { isValidElement, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

// Renders Jarvis's answers: headings, lists, tables, links and code blocks
// with syntax colors and a copy button. Raw HTML is not rendered (safe).

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children)
    ? children
    : null;
  const language = code?.props.className?.match(/language-([\w+-]+)/)?.[1] ?? "";

  async function copy() {
    await navigator.clipboard.writeText(textOf(children).replace(/\n$/, ""));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/10 bg-black/40">
      <div className="flex items-center justify-between border-b border-white/5 px-3 py-1.5">
        <span className="font-mono text-xs text-muted">{language || "code"}</span>
        <button
          type="button"
          onClick={copy}
          className="rounded px-2 py-0.5 text-xs text-muted transition-colors hover:bg-white/5 hover:text-accent"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[0.85rem] leading-relaxed">{children}</pre>
    </div>
  );
}

const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.85em] text-accent">
        {children}
      </code>
    ),
  a: ({ href, children }) => {
    // Memory notes from the remember / update_memory / forget tools.
    const memory = href?.match(/^memory:(saved|updated|forgotten)$/)?.[1];
    if (memory) {
      const label = { saved: "Remembered", updated: "Memory updated", forgotten: "Forgotten" }[memory];
      return (
        <a
          href="/memory"
          className={`my-1 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs no-underline transition-colors ${
            memory === "forgotten"
              ? "border-white/10 text-muted hover:border-white/20"
              : "border-accent/30 bg-accent/5 text-accent hover:border-accent/50"
          }`}
          title="Open memory"
        >
          <span aria-hidden>🧠</span>
          <span className="shrink-0 font-medium">{label}:</span>
          <span className={`truncate ${memory === "forgotten" ? "line-through" : "text-foreground/90"}`}>
            {children}
          </span>
        </a>
      );
    }
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" className="text-accent underline underline-offset-2">
        {children}
      </a>
    );
  },
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-lg font-semibold first:mt-0">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-base font-semibold first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 font-semibold first:mt-0">{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-accent/40 pl-3 text-muted">{children}</blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-white/15 px-2 py-1.5 text-left font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-white/5 px-2 py-1.5">{children}</td>,
  hr: () => <hr className="my-4 border-white/10" />,
  img: ({ src, alt }) => {
    // Only show Jarvis's own generated images; anything else becomes a plain link.
    if (typeof src !== "string" || !src.startsWith("/api/images/")) {
      return typeof src === "string" ? (
        <a href={src} target="_blank" rel="noreferrer noopener" className="text-accent underline">
          {alt || src}
        </a>
      ) : null;
    }
    return (
      <span className="my-3 block">
        <a href={src} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-protected image */}
          <img
            src={src}
            alt={alt ?? "Generated image"}
            loading="lazy"
            className="max-h-[28rem] w-auto max-w-full rounded-lg border border-white/10 bg-black/30"
          />
        </a>
        <span className="mt-1.5 flex gap-3 text-xs text-muted">
          <a href={src} target="_blank" rel="noreferrer" className="hover:text-accent">
            Open full size
          </a>
          <a href={src} download className="hover:text-accent">
            Download
          </a>
        </span>
      </span>
    );
  },
};

export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
      components={components}
      urlTransform={(url) => (/^memory:(saved|updated|forgotten)$/.test(url) ? url : defaultUrlTransform(url))}
    >
      {children}
    </ReactMarkdown>
  );
}
