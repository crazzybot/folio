/**
 * csp.ts — The UI's Content Security Policy, and the types its files are
 * served as: by the desktop app over app:// (desktop/src/main.ts) and by the
 * Folio server over HTTP (packages/mcp/src/serve/daemon.ts).
 *
 * Inline styles are needed for React `style` props; images may be remote.
 * Documents are sanitized before rendering (MarkdownViewer.tsx); this
 * policy is the second layer: no inline scripts, frames, plugins, forms or
 * <base> rewriting even if markup slipped through.
 */

export const CONTENT_SECURITY_POLICY = contentSecurityPolicy();

/**
 * The policy, with the origins the page may call besides its own: the
 * desktop app's page names the Folio server it calls
 * (desktop/src/main.ts), and nothing else.
 */
export function contentSecurityPolicy(connect: readonly string[] = []): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    ["connect-src 'self'", ...connect].join(" "),
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

/** The UI build's file types; anything else isn't served. */
export const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};
