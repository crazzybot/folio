// @vitest-environment jsdom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { nextNotePlace, useNotePlace } from "./readerPrefs";

afterEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
});

/** The note place a fresh render reads from storage. */
function storedNotePlace(): string {
  let id = "";
  function Probe() {
    id = useNotePlace()[0].id;
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(Probe)));
  root.unmount();
  return id;
}

describe("useNotePlace", () => {
  it("is Beside when nothing was chosen", () => {
    expect(storedNotePlace()).toBe("beside");
  });

  it("keeps an earlier choice: In margin showed the icons only, which is Icons now", () => {
    localStorage.setItem("folio.notePlace", "margin");
    expect(storedNotePlace()).toBe("icons");
    localStorage.setItem("folio.notePlace", "inline");
    expect(storedNotePlace()).toBe("inline");
  });
});

describe("nextNotePlace", () => {
  it("goes Inline, Beside, Icons, and round again", () => {
    expect(nextNotePlace("inline")).toBe("beside");
    expect(nextNotePlace("beside")).toBe("icons");
    expect(nextNotePlace("icons")).toBe("inline");
  });
});
