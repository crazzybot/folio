import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ExtraProps } from "react-markdown";
import { composite, contrastLevel, contrastRatio, parseColor, toCss, toHex, toHsl, toOklch, toRgb } from "../smartValues/color";
import type { ParsedColor, Rgba } from "../smartValues/color";
import { placeValueCard } from "../smartValues/placement";
import { visibleHeight, visibleWidth } from "../viewport";
import CodeReference from "./CodeReference";
import { LinkContext } from "./MarkdownLink";
import styles from "./SmartValue.module.css";

// The card waits a moment under the pointer, and lingers a moment after it,
// so the pointer can cross the gap to the card's Copy buttons
const OPEN_DELAY_MS = 300;
const CLOSE_DELAY_MS = 200;

type CodeProps = React.HTMLAttributes<HTMLElement> & ExtraProps & { "data-value-kind"?: string };

/**
 * The `code` component: plain code, except inline code that
 * rehypeSmartValues marked as a value (docs/design/smart-values.md). A
 * colour gets a chip before its text and a card on hover or focus. A path of
 * the workspace is a link (docs/design/handoffs.md); a code block's text
 * ends with a newline, so it never is one.
 */
export default function MarkdownCode({ node: _node, children, ...rest }: CodeProps): React.ReactElement {
  const kind = rest["data-value-kind"];
  // Parsed again here rather than trusted from the attribute: raw HTML can set it too
  const color = kind === "color" && typeof children === "string" ? parseColor(children) : null;
  const links = useContext(LinkContext);
  if (color === null) {
    const path = typeof children === "string" ? (links?.inlinePath?.(children) ?? null) : null;
    return <CodeReference {...rest} path={path}>{children}</CodeReference>;
  }
  return (
    <ColorValue color={color} codeProps={rest}>
      {children as string}
    </ColorValue>
  );
}

/** The page's text and background colours, from the article's computed style. */
function pageColors(el: Element): { text: Rgba; background: Rgba } {
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const text = parseColor(getComputedStyle(el).color) ?? { r: 0, g: 0, b: 0, a: 1 };
  let background: Rgba | null = null;
  for (let at: Element | null = el; at !== null && background === null; at = at.parentElement) {
    const bg = parseColor(getComputedStyle(at).backgroundColor);
    if (bg !== null && bg.a > 0) background = composite(bg, white);
  }
  return { text: composite(text, background ?? white), background: background ?? white };
}

interface ColorValueProps {
  color: ParsedColor;
  codeProps: React.HTMLAttributes<HTMLElement>;
  children: string;
}

function ColorValue({ color, codeProps, children }: ColorValueProps): React.ReactElement {
  const codeRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Focus handed back from the card (Escape) mustn't open it again
  const quietFocus = useRef(false);
  // The value the card is open on (this code element), or null when closed
  const [openOn, setOpenOn] = useState<HTMLElement | null>(null);
  const open = openOn !== null;

  const later = useCallback((next: boolean, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpenOn(next ? codeRef.current : null), delay);
  }, []);
  const now = useCallback((next: boolean) => {
    clearTimeout(timer.current);
    setOpenOn(next ? codeRef.current : null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Scrolling moves the value away from its card: close it
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && cardRef.current?.contains(event.target)) return;
      now(false);
    };
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [open, now]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      now(false);
    } else if ((event.key === "Enter" || event.key === "ArrowDown") && open) {
      // Into the card, for its Copy buttons
      event.preventDefault();
      cardRef.current?.querySelector("button")?.focus();
    }
  };

  const hex = toHex(color);
  return (
    <>
      <code
        {...codeProps}
        ref={codeRef}
        tabIndex={0}
        aria-label={`Colour ${children}`}
        aria-expanded={open}
        onMouseEnter={() => later(true, OPEN_DELAY_MS)}
        onMouseLeave={() => later(false, CLOSE_DELAY_MS)}
        onFocus={() => {
          if (quietFocus.current) quietFocus.current = false;
          else now(true);
        }}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Node && cardRef.current?.contains(event.relatedTarget))) now(false);
        }}
        onKeyDown={onKeyDown}
      >
        {/* Not the document's text: kept out of highlights, Find and screen readers */}
        <span
          className={styles.chip}
          data-marks-skip=""
          aria-hidden="true"
          style={{ "--value-color": toCss(color) } as React.CSSProperties}
        />
        {children}
      </code>
      {openOn !== null && (
        <ColorCard
          ref={cardRef}
          color={color}
          label={hex}
          anchor={openOn}
          onEnter={() => now(true)}
          onLeave={() => later(false, CLOSE_DELAY_MS)}
          onClose={() => {
            now(false);
            quietFocus.current = true;
            codeRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

interface ColorCardProps {
  ref: React.Ref<HTMLDivElement>;
  color: ParsedColor;
  label: string;
  anchor: HTMLElement;
  onEnter: () => void;
  onLeave: () => void;
  onClose: () => void;
}

function ColorCard({ ref, color, label, anchor, onEnter, onLeave, onClose }: ColorCardProps): React.ReactElement {
  const own = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [page] = useState(() => pageColors(anchor));

  useLayoutEffect(() => {
    const el = own.current;
    if (el === null) return;
    const box = anchor.getBoundingClientRect();
    setPosition(
      placeValueCard(box, { width: el.offsetWidth, height: el.offsetHeight }, { width: visibleWidth(), height: visibleHeight() }),
    );
  }, [anchor]);

  const setRefs = (el: HTMLDivElement | null) => {
    own.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref !== null) ref.current = el;
  };

  const shown = composite(color, page.background);
  const asText = contrastRatio(shown, page.background);
  const behindText = contrastRatio(page.text, shown);
  const forms: [string, string][] = [
    ["Hex", toHex(color)],
    ["RGB", toRgb(color)],
    ["HSL", toHsl(color)],
    ["OKLCH", toOklch(color)],
  ];

  return createPortal(
    <div
      ref={setRefs}
      role="group"
      aria-label={`Colour ${label}`}
      className={styles.card}
      style={position === null ? { visibility: "hidden" } : { left: position.left, top: position.top }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && (own.current?.contains(next) || anchor.contains(next)))) onLeave();
      }}
    >
      <div className={styles.swatch} style={{ "--value-color": toCss(color) } as React.CSSProperties} aria-hidden="true" />
      <dl className={styles.forms}>
        {forms.map(([name, value]) => (
          <div key={name} className={styles.form}>
            <dt>{name}</dt>
            <dd>
              <code>{value}</code>
              <CopyButton value={value} name={name} />
            </dd>
          </div>
        ))}
      </dl>
      <dl className={styles.contrast}>
        <div className={styles.form}>
          <dt>As text on this page</dt>
          <dd>
            {asText.toFixed(1)}:1 <span className={styles.level}>{contrastLevel(asText)}</span>
          </dd>
        </div>
        <div className={styles.form}>
          <dt>Behind this page's text</dt>
          <dd>
            {behindText.toFixed(1)}:1 <span className={styles.level}>{contrastLevel(behindText)}</span>
          </dd>
        </div>
      </dl>
      {!color.inGamut && <p className={styles.note}>Outside sRGB: shown and converted at the nearest colour that fits.</p>}
    </div>,
    document.body,
  );
}

function CopyButton({ value, name }: { value: string; name: string }): React.ReactElement {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 1500);
    return () => clearTimeout(timer);
  }, [status]);
  const label = status === "copied" ? "Copied" : status === "failed" ? "Couldn't copy" : `Copy ${name}`;
  return (
    <button
      type="button"
      className={styles.copy}
      aria-label={label}
      title={label}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => setStatus("copied"),
          () => setStatus("failed"),
        )
      }
    >
      {status === "copied" ? "Copied" : "Copy"}
    </button>
  );
}
