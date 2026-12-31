import { useCallback, useEffect, useState } from "react";
import { parseDocumentSort } from "./documentSort";
import type { DocumentSort } from "./documentSort";
import { getItem, setItem } from "./storage";

// The opening line of review notes, in the browser; and, in the desktop app,
// that an earlier version's was moved to settings.json
const INTRO_ON_KEY = "folio.reviewIntroOn";
const INTRO_KEY = "folio.reviewIntro";
const INTRO_MOVED_KEY = "folio.reviewIntroInSettings";

/**
 * Reading preferences chosen in the header's display options menu, each
 * remembered per browser / desktop install (storage.ts). Applied as CSS
 * variables on the app root (see App.tsx and MarkdownViewer.module.css).
 */

/** How wide the rendered document may grow. */
export const READING_WIDTHS = [
  { id: "narrow", label: "Narrow", value: "720px" },
  { id: "medium", label: "Medium", value: "880px" },
  { id: "wide", label: "Wide", value: "1200px" },
  { id: "full", label: "Full", value: "none" },
] as const;

/** Base font size of the rendered document; headings and code scale with it. */
export const FONT_SIZES = [
  { id: "small", label: "Small", value: "13px" },
  { id: "medium", label: "Medium", value: "14px" },
  { id: "large", label: "Large", value: "16px" },
  { id: "x-large", label: "Extra large", value: "18px" },
] as const;

/** The document's built-in style (documentStyles.css); "default" adds nothing. */
export const DOC_STYLES = [
  { id: "default", label: "Default", value: "default" },
  { id: "book", label: "Book", value: "book" },
  { id: "compact", label: "Compact", value: "compact" },
] as const;

/**
 * Where notes are shown (docs/design/notes-column.md): in the text under
 * their passage, in a column beside the text (inline when the window is too
 * narrow for it, which the hint says before it happens), or as icons only.
 */
export const NOTE_PLACES = [
  { id: "inline", label: "Inline", hint: "Under the passage, in the text", button: "Notes: inline" },
  { id: "beside", label: "Beside", hint: "In a column; inline on narrow windows", button: "Notes: beside the text" },
  { id: "icons", label: "Icons", hint: "A marker in the margin; open it to read", button: "Notes: icons in the margin" },
] as const;

export type ReadingWidth = (typeof READING_WIDTHS)[number];
export type DocStyle = (typeof DOC_STYLES)[number];
export type FontSize = (typeof FONT_SIZES)[number];
export type NotePlace = (typeof NOTE_PLACES)[number];

interface Option {
  readonly id: string;
}

/** One of `options`, remembered under `storageKey`, with a setter taking an option id. */
function useStoredOption<T extends Option>(
  options: readonly T[],
  storageKey: string,
  fallback: T,
  /** Ids an earlier version stored, and the option each now is. */
  renamed: Readonly<Record<string, T["id"]>> = {},
): [T, (id: T["id"]) => void] {
  const [current, setCurrent] = useState<T>(() => {
    const saved = getItem(storageKey);
    const id = saved === null ? null : (renamed[saved] ?? saved);
    return options.find((o) => o.id === id) ?? fallback;
  });

  const choose = useCallback(
    (id: T["id"]) => {
      const next = options.find((o) => o.id === id) ?? fallback;
      setCurrent(next);
      setItem(storageKey, next.id);
    },
    [options, storageKey, fallback],
  );

  return [current, choose];
}

/** An on / off preference remembered under `storageKey`. */
function useStoredFlag(storageKey: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    const saved = getItem(storageKey);
    return saved === null ? fallback : saved === "true";
  });
  const choose = useCallback(
    (next: boolean) => {
      setOn(next);
      setItem(storageKey, String(next));
    },
    [storageKey],
  );
  return [on, choose];
}

/**
 * Whether the outline is pinned as a column beside the document; else it's
 * a drop-down from its button (docs/design/outline-dropdown.md). The key
 * said whether the column was shown, so a reader who had it shown keeps it.
 */
export function useOutlinePinned(): [boolean, (pinned: boolean) => void] {
  return useStoredFlag("folio.outline", false);
}

/** The live demo's guide (GuidePanel.tsx): whether it's open, and whether the app it ends with was opened. */
export function useGuideOpen(): [boolean, (open: boolean) => void] {
  return useStoredFlag("folio.guideOpen", true);
}

export function useGuideRan(): [boolean, (ran: boolean) => void] {
  return useStoredFlag("folio.guideRan", false);
}

/** How front matter is shown in the document header: as a table of properties, or as written. */
export const FRONT_MATTER_VIEWS = [
  { id: "table", label: "Table" },
  { id: "source", label: "YAML" },
] as const;

export type FrontMatterView = (typeof FRONT_MATTER_VIEWS)[number];

/**
 * Whether the document header's front matter properties are open, and how
 * they're shown: one choice for every document, in the header and under the
 * document bar alike (docs/design/frontmatter-properties.md).
 */
export function useFrontMatterPrefs(): {
  open: boolean;
  setOpen: (open: boolean) => void;
  view: FrontMatterView;
  setView: (id: FrontMatterView["id"]) => void;
} {
  const [open, setOpen] = useStoredFlag("folio.frontMatterOpen", false);
  const [view, setView] = useStoredOption(FRONT_MATTER_VIEWS, "folio.frontMatterView", FRONT_MATTER_VIEWS[0]);
  return { open, setOpen, view, setView };
}

/** Whether values in inline code, such as colours, get a chip and a card (Display menu; smart-values.md). */
export function useSmartValues(): [boolean, (on: boolean) => void] {
  return useStoredFlag("folio.smartValues", true);
}

/** Whether the sidebar groups documents by folder (sidebar header toggle). */
export function useGroupByFolder(): [boolean, (grouped: boolean) => void] {
  return useStoredFlag("folio.groupByFolder", true);
}

/** The Documents list's order (sidebar header's Sort menu; document-sort.md): one for the app. */
export function useDocumentSort(): [DocumentSort, (sort: DocumentSort) => void] {
  const [sort, setSort] = useState<DocumentSort>(() => parseDocumentSort(getItem("folio.documentSort")));
  const choose = useCallback((next: DocumentSort) => {
    setSort(next);
    setItem("folio.documentSort", next);
  }, []);
  return [sort, choose];
}

/** Whether the sidebar search also searches document text (search box toggle, ⇧⌘F). */
export function useSearchDocumentText(): [boolean, (on: boolean) => void] {
  return useStoredFlag("folio.searchDocumentText", false);
}

/**
 * The opening line of review notes (Settings): whether there is one, and its
 * wording ("" for the default; {documents} is replaced with the file name or
 * "3 documents").
 *
 * The desktop app keeps it in settings.json, where the MCP server reads it
 * too, so an agent's notes start as copied ones do. The browser (the live
 * demo) keeps it with the view preferences.
 */
export function useReviewIntro(): {
  on: boolean;
  setOn: (on: boolean) => void;
  text: string;
  setText: (text: string) => void;
} {
  const settings = window.markdownApi?.settings;
  const [on, setOnState] = useState(() => getItem(INTRO_ON_KEY) !== "false");
  const [text, setTextState] = useState(() => getItem(INTRO_KEY) ?? "");

  useEffect(() => {
    if (settings === undefined) return;
    const show = (s: { reviewIntroOn: boolean; reviewIntro: string }) => {
      setOnState(s.reviewIntroOn);
      setTextState(s.reviewIntro);
    };
    void settings.get().then((saved) => {
      // Saved by an earlier version with the view preferences: moved to settings.json once
      if (getItem(INTRO_MOVED_KEY) === null) {
        setItem(INTRO_MOVED_KEY, "1");
        const oldOn = getItem(INTRO_ON_KEY);
        const oldText = getItem(INTRO_KEY);
        if (oldOn !== null || oldText !== null) {
          void settings
            .set({ reviewIntroOn: oldOn !== "false", reviewIntro: oldText ?? "" })
            .then(show);
          return;
        }
      }
      show(saved);
    });
    return settings.onChange(show);
  }, [settings]);

  const setOn = useCallback(
    (next: boolean) => {
      setOnState(next);
      if (settings) void settings.set({ reviewIntroOn: next });
      else setItem(INTRO_ON_KEY, String(next));
    },
    [settings],
  );
  const setText = useCallback(
    (next: string) => {
      setTextState(next);
      if (settings) void settings.set({ reviewIntro: next });
      else setItem(INTRO_KEY, next);
    },
    [settings],
  );
  return { on, setOn, text, setText };
}

/** Don't send these notes again (the Send dialog, docs/design/sending-notes.md): on by default, remembered. */
export function useMarkSent(): [boolean, (on: boolean) => void] {
  return useStoredFlag("folio.markSent", true);
}

export function useReadingWidth(): [ReadingWidth, (id: ReadingWidth["id"]) => void] {
  return useStoredOption<ReadingWidth>(READING_WIDTHS, "folio.readingWidth", READING_WIDTHS[1]);
}

/**
 * Where notes are shown (display options menu, ⌥⌘N): beside the text by
 * default. "In margin" showed only the icons, which is **Icons** now.
 */
export function useNotePlace(): [NotePlace, (id: NotePlace["id"]) => void] {
  return useStoredOption<NotePlace>(NOTE_PLACES, "folio.notePlace", NOTE_PLACES[1], NOTE_PLACE_RENAMED);
}

/** Whether the document shows resolved notes too (the notes menu); hidden by default. */
export function useShowResolved(): [boolean, (on: boolean) => void] {
  return useStoredFlag("folio.showResolvedNotes", false);
}

const NOTE_PLACE_RENAMED = { margin: "icons" } as const;

/** The mode after `id`, for ⌥⌘N: Inline, Beside, Icons, and round again. */
export function nextNotePlace(id: NotePlace["id"]): NotePlace["id"] {
  const at = NOTE_PLACES.findIndex((n) => n.id === id);
  return (NOTE_PLACES[(at + 1) % NOTE_PLACES.length] ?? NOTE_PLACES[0]).id;
}

export function useDocStyle(): [DocStyle, (id: DocStyle["id"]) => void] {
  return useStoredOption<DocStyle>(DOC_STYLES, "folio.docStyle", DOC_STYLES[0]);
}

export function useFontSize(): [FontSize, (id: FontSize["id"]) => void] {
  return useStoredOption<FontSize>(FONT_SIZES, "folio.fontSize", FONT_SIZES[1]);
}
