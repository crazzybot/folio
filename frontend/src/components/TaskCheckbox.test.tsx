// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import TaskCheckbox from "./TaskCheckbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("clears a reused task box when its task is open", async () => {
  const div = document.createElement("div");
  const root = createRoot(div);
  // remark-gfm gives a done task `checked`, and an open one no `checked` at all
  await act(() => root.render(<TaskCheckbox type="checkbox" disabled checked />));
  await act(() => root.render(<TaskCheckbox type="checkbox" disabled />));
  expect(div.querySelector("input")?.checked).toBe(false);
  await act(() => root.render(<TaskCheckbox type="checkbox" disabled checked />));
  expect(div.querySelector("input")?.checked).toBe(true);
  root.unmount();
});
