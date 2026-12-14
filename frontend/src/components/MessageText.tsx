/**
 * MessageText.tsx — A note's or reply's text in its thread, as light
 * Markdown (docs/design/agent-integration.md): agents answer in Markdown, so
 * their bold, lists and code read as such.
 *
 * Raw HTML is dropped, images show their alt text, and there are no
 * diagrams, math or highlighting: a message never loads anything. On a
 * click it opens only a document of the workspace, in Folio, and code of
 * the workspace it names by line, in the editor (docs/design/handoffs.md).
 * Any other link is text with the address in its tooltip. The text is
 * untrusted, so it's sanitised as the document is.
 */

import { useContext, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { messageInlinePath } from "../messageLinks";
import { MessageLinksContext } from "../messageLinksContext";
import CodeReference from "./CodeReference";
import MarkdownLink, { LinkContext } from "./MarkdownLink";
import type { LinkHandlers } from "./MarkdownLink";
import styles from "./MessageText.module.css";

// Headings would outshout the thread: they read as a bold line
const heading: Components["h1"] = ({ children }) => (
  <p>
    <strong>{children}</strong>
  </p>
);

/** Inline code: a link when it's exactly a file and its lines. A code block's text ends with a newline, so it never is. */
const Code: Components["code"] = ({ children }) => {
  const links = useContext(MessageLinksContext);
  const path = links !== null && typeof children === "string" ? messageInlinePath(children, links.idsByLocation) : null;
  return <CodeReference path={path}>{children}</CodeReference>;
};

const DOCUMENTS_ONLY: NonNullable<LinkHandlers["kinds"]> = new Set(["document"]);

const components: Components = {
  a: ({ node: _node, ...props }) => <MarkdownLink {...props} className={styles.link} />,
  code: Code,
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
};

export default function MessageText({ text }: { text: string }): React.ReactElement {
  const links = useContext(MessageLinksContext);
  // Always its own: a thread is shown inside the document's view, whose links do more
  const handlers = useMemo<LinkHandlers>(
    () => ({
      kinds: DOCUMENTS_ONLY,
      resolve: (href) => links?.resolve(href) ?? null,
      resolveImage: () => null,
      onAnchor: () => undefined,
      onOpenDocument: (id, anchor, lines) => links?.onOpenDocument(id, anchor, lines),
    }),
    [links],
  );
  return (
    <div className={styles.message}>
      <LinkContext.Provider value={handlers}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, defaultSchema]]} components={components} skipHtml>
        {text}
      </ReactMarkdown>
      </LinkContext.Provider>
    </div>
  );
}
