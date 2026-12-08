# Smart values: colours in inline code

Status: implemented (2026-12-07): colours. Builds on
[marks.md](marks.md) (the text model highlights anchor to).

Specs and design notes are full of values a reader has to work out in
their head, and the commonest is a colour: a palette table of hex codes,
`oklch()` tokens, a CSS name. Folio recognizes a colour written as inline
code and shows it: a chip of the colour before the value, and a card with
the colour in other forms and its contrast. The text doesn't change.
Read-only stays true: these are decorations in the rendered view only.

## Decisions

| Question | Decision |
|---|---|
| Where colours are recognized | Inline code only. Backticks say "this is a literal"; in prose `#abc` is just as likely an issue, a heading or a tag. Not in code blocks |
| What matches | The whole code span, strictly: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklch()`, `oklab()`, in the modern (`11 22 34 / 50%`) or legacy (`11, 22, 34, 0.5`) syntax, and the CSS named colours. `` `#ffd27a is the beam` `` doesn't match |
| Short numbers | A three- or four-digit hex made of digits only (`#226`, `#1234`) is skipped: in code it's more often an issue or PR. The greys with one repeated digit (`#000`, `#333`) are kept |
| Not colours | `transparent`, `currentColor`, `var(…)`, `color-mix(…)`: nothing to show |
| Inline | A chip before the value, with a ring in the code's own colour so a colour close to the page still shows, and a checkerboard behind alpha |
| Card | On hover (after 300 ms) or keyboard focus: a large swatch; Hex, RGB, HSL and OKLCH, each with **Copy**; the WCAG contrast ratio as text on the page and behind the page's text, with the level it meets |
| Out of sRGB | An `oklch()` or `oklab()` colour outside sRGB is clipped to it, and the card says so |
| Text, highlights and Find | The chip is `data-marks-skip` and `aria-hidden`, so the text model, Find and highlights see the document as written; existing anchors don't move |
| Turning it off | **Aa** → **Smart values** (On / Off), and the same switch in Settings; on by default |

## 1. Pipeline

- `smartValues/color.ts` parses a colour into numbers (sRGB 0–255 and
  alpha) and writes its other forms. OKLab uses Björn Ottosson's
  matrices.
- `smartValues/registry.ts` lists the recognizers: one kind (`color`) so
  far, each a strict match on the whole code span. Later kinds (dates,
  durations, cron lines) are added here.
- `smartValues/rehypeSmartValues.ts` runs after `rehype-sanitize` and
  `rehype-highlight`, and only adds `data-value-kind` to inline `code`
  elements (outside `pre`) whose single text child matches. The text is
  untouched.
- The `code` component (`components/SmartValue.tsx`) parses the text
  again rather than trusting the attribute, which raw HTML can set too,
  and renders the chip and the card.

## 2. Security

Nothing here loosens the sanitizer or the CSP. The colour that draws a
chip or a swatch is written from the parsed numbers (`rgb(r g b / a)`) and
set as a CSS custom property (`--value-color`), never copied from the
document, so a crafted code span can't inject CSS.

## 3. The card

- In a portal, placed under the value, or above it when there's no room
  below, inside the window (`smartValues/placement.ts`).
- It takes the pointer, unlike the sidebar's hover card, for its **Copy**
  buttons: it stays open while the pointer crosses to it (200 ms grace).
- Keyboard: a colour value is focusable (`Tab`), labelled "Colour
  #ffd27a"; focus opens the card, `Enter` or `↓` moves into it, `Esc`
  closes it and returns to the value.
- Scrolling closes it. Print hides it and keeps the chip.
- Contrast is measured against the page's own colours, read from the
  document's computed style, so it follows the theme, the document style
  and custom CSS. A see-through colour is composited over the page's
  background first.

## 4. Tests

- `color.test.ts`: what parses and what doesn't, the other forms, contrast.
- `rehypeSmartValues.test.ts`: which code spans are marked (tables, lists,
  headings), code blocks and prose left alone; the card's placement.
- `SmartValue.test.ts`: chips are skipped by the text model and Find, the
  chip's colour comes from the parsed numbers, and other code is unchanged.

## Not done

- Other kinds of value (dates, epoch times, cron lines, durations, CSS
  lengths, sizes, keys, file references).
- Colours inside code blocks.
- A strip of swatches above a table whose column is all colours.
