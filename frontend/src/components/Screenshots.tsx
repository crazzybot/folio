/**
 * Screenshots.tsx — The screenshots of a note, reply or message
 * (docs/design/note-screenshots.md §1): the box that takes them by paste or
 * drop, their thumbnails with captions, and the full-size view.
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MAX_CAPTION } from "../../../packages/core/src/markTypes";
import { addNoteImage, canAddImages, noteImageUrl } from "../api";
import { countLabel, isScreenshot, MAX_IMAGES, pastedImages, prepareImage, SCREENSHOT_ICON_PATH } from "../screenshots";
import type { NoteImage } from "../types";
import styles from "./Screenshots.module.css";

const TOO_MANY = `At most ${MAX_IMAGES} screenshots here`;
const WRONG_TYPE = "Only PNG, JPEG, WebP and GIF images can be added";

export interface ScreenshotBox {
  images: readonly NoteImage[];
  onChange: (images: NoteImage[]) => void;
  /** For the element around the text field: paste and drop on it add images. */
  props: React.HTMLAttributes<HTMLElement>;
  /** One is being prepared and stored: saving waits for it. */
  adding: boolean;
  over: boolean;
  error: string | null;
}

/**
 * Paste and drop for a box whose images are `images`. `owner`: the note or
 * reply they're on, where one box serves several; an image still being
 * added when it changes isn't put on the next one. In the live demo, which
 * keeps none, it does nothing.
 */
export function useScreenshotBox(images: readonly NoteImage[], onChange: (images: NoteImage[]) => void, owner: string | null = ""): ScreenshotBox {
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  // As of now: an image is stored a moment after it's pasted, and another may come meanwhile
  const latest = useRef({ images, onChange, owner });
  useEffect(() => {
    latest.current = { images, onChange, owner };
  });
  // What was wrong was about the note it was said on
  const [saidOn, setSaidOn] = useState(owner);
  if (saidOn !== owner) {
    setSaidOn(owner);
    setError(null);
    setOver(false);
  }
  const reserved = useRef(0);

  const change = (next: NoteImage[]) => {
    latest.current = { ...latest.current, images: next };
    latest.current.onChange(next);
  };

  const add = async (files: readonly File[]) => {
    const room = Math.max(0, MAX_IMAGES - latest.current.images.length - reserved.current);
    const taken = files.slice(0, room);
    const to = latest.current.owner;
    setError(taken.length < files.length ? TOO_MANY : null);
    if (taken.length === 0) return;
    reserved.current += taken.length;
    setPending((n) => n + taken.length);
    // One after another: they stay in the order they were given
    for (const file of taken) {
      try {
        const image = await addNoteImage(await prepareImage(file));
        if (latest.current.owner !== to) continue;
        const now = latest.current.images;
        if (!now.some((i) => i.sha1 === image.sha1)) change([...now, image]);
      } catch (err) {
        console.error("Couldn't add the screenshot", err);
        setError(err instanceof Error && err.name === "ApiError" ? err.message : "Couldn't read this image");
      } finally {
        reserved.current -= 1;
        setPending((n) => n - 1);
      }
    }
  };

  const props: React.HTMLAttributes<HTMLElement> & { "data-image-drop"?: string } = !canAddImages
    ? {}
    : {
        // The window leaves drops here to the box (useFileDrop.ts)
        "data-image-drop": "",
        onPaste: (e) => {
          const files = pastedImages(e.clipboardData);
          if (files.length === 0) return;
          e.preventDefault();
          void add(files);
        },
        onDragOver: (e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        },
        onDragLeave: (e) => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
        },
        onDrop: (e) => {
          setOver(false);
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          const files = [...e.dataTransfer.files];
          const accepted = files.filter(isScreenshot);
          if (accepted.length === 0) setError(WRONG_TYPE);
          else void add(accepted);
        },
      };

  return {
    images,
    onChange: (next) => {
      setError(null);
      change(next);
    },
    props,
    adding: pending > 0,
    over,
    error,
  };
}

/** Under a text field: its screenshots, each with × and a caption, and how to add one. */
export function ScreenshotFields({
  box,
  onKeyDown,
}: {
  box: ScreenshotBox;
  /** The text field's shortcuts, in a caption too. */
  onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void;
}): React.ReactElement | null {
  const { images, onChange, adding, over, error } = box;
  if (!canAddImages && images.length === 0) return null;
  return (
    <div className={styles.fields}>
      {images.length > 0 && (
        <ul className={styles.list} aria-label="Screenshots">
          {images.map((image, i) => (
            <li key={image.sha1} className={styles.row}>
              <Thumbnail image={image} n={i + 1} />
              <input
                className={styles.caption}
                value={image.caption ?? ""}
                onChange={(e) => {
                  const { caption: _old, ...rest } = image;
                  onChange(images.map((other, at) => (at !== i ? other : e.target.value === "" ? rest : { ...rest, caption: e.target.value })));
                }}
                onKeyDown={(e) => {
                  // In a form, Enter would send it
                  if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) e.preventDefault();
                  else onKeyDown?.(e);
                }}
                maxLength={MAX_CAPTION}
                placeholder="Caption (optional)"
                aria-label={`Caption of screenshot ${i + 1}`}
              />
              <button
                type="button"
                className={styles.remove}
                onClick={() => onChange(images.filter((_, at) => at !== i))}
                aria-label={`Remove screenshot ${i + 1}`}
                title="Remove screenshot"
              >
                <Cross />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={`${styles.hint} ${over ? styles.hintOver : ""} ${error !== null && !over ? styles.error : ""}`} role="status">
        {over ? "Drop to add the screenshot" : adding ? "Adding the screenshot…" : (error ?? "Paste or drop a screenshot")}
      </div>
    </div>
  );
}

/** Saved screenshots, under their text: a click opens one at full size. */
export function Screenshots({ images }: { images: readonly NoteImage[] }): React.ReactElement | null {
  if (images.length === 0) return null;
  return (
    <ul className={styles.saved} aria-label="Screenshots">
      {images.map((image, i) => (
        <li key={`${i}:${image.sha1}`} className={styles.shot}>
          <Thumbnail image={image} n={i + 1} />
          {image.caption !== undefined && <span className={styles.captionText}>{image.caption}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Beside a closed note's text: how many screenshots it has. */
export function ScreenshotCount({ count }: { count: number }): React.ReactElement | null {
  if (count === 0) return null;
  return (
    <span className={styles.count} title={countLabel(count)}>
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={SCREENSHOT_ICON_PATH} />
      </svg>
      <span aria-label={countLabel(count)}>{count}</span>
    </span>
  );
}

/** The image as a `data:` URL; null while it's read, false when it can't be. */
function useImageUrl(image: NoteImage): string | null | false {
  const [loaded, setLoaded] = useState<{ sha1: string; url: string | false } | null>(null);
  const { sha1 } = image;
  useEffect(() => {
    let current = true;
    noteImageUrl(sha1).then(
      (url) => current && setLoaded({ sha1, url }),
      () => current && setLoaded({ sha1, url: false }),
    );
    return () => {
      current = false;
    };
  }, [sha1]);
  return loaded?.sha1 === sha1 ? loaded.url : null;
}

function Thumbnail({ image, n }: { image: NoteImage; n: number }): React.ReactElement {
  const url = useImageUrl(image);
  const [open, setOpen] = useState(false);
  const name = `Screenshot ${n}${image.caption === undefined ? "" : `: ${image.caption}`}`;
  return (
    <>
      <button
        type="button"
        className={styles.thumbnail}
        disabled={typeof url !== "string"}
        onClick={() => setOpen(true)}
        aria-label={`Open ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
        title={url === false ? "The image is missing" : "Open at full size"}
      >
        {typeof url === "string" ? <img src={url} alt="" /> : url === false ? "?" : ""}
      </button>
      {open && typeof url === "string" && <FullSize url={url} image={image} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The image over the window; a click or Escape closes it. */
function FullSize({ url, image, name, onClose }: { url: string; image: NoteImage; name: string; onClose: () => void }): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const el = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    el?.querySelector("button")?.focus();
    // The note under it closes on a press elsewhere and on Escape: neither
    // reaches it while the image is open
    const keep = (e: Event) => e.stopPropagation();
    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
      } else if (e.key === "Tab") e.preventDefault(); // Close is all there is to focus
    };
    el?.addEventListener("pointerdown", keep);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      el?.removeEventListener("pointerdown", keep);
      window.removeEventListener("keydown", onKeyDown, true);
      opener?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div
      ref={ref}
      className={styles.full}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={(e) => {
        // React passes it on to the note the image is in
        e.stopPropagation();
        onClose();
      }}
    >
      <img src={url} alt={name} width={image.width} height={image.height} />
      {image.caption !== undefined && <p className={styles.fullCaption}>{image.caption}</p>}
      <button type="button" className={styles.fullClose} aria-label="Close" title="Close (Escape)">
        <Cross size={16} />
      </button>
    </div>,
    document.body,
  );
}

function Cross({ size = 12 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}
