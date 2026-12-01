// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readTasks, taskBoxes } from "./taskList";

/** An article as the viewer renders a task list (remark-gfm). */
function article(html: string): HTMLElement {
  const el = document.createElement("article");
  el.innerHTML = html;
  return el;
}

const PLAN = `
<h1>Plan</h1>
<p>Intro</p>
<h2>Phase 1</h2>
<ul class="contains-task-list">
  <li class="task-list-item"><input type="checkbox" disabled checked> Scan the <code>tasks</code>
    <ul class="contains-task-list">
      <li class="task-list-item"><input type="checkbox" disabled> Count nested ones</li>
    </ul>
  </li>
</ul>
<h2>Phase 2</h2>
<ol><li class="task-list-item"><input type="checkbox" disabled>   Show   the menu</li></ol>
`;

describe("readTasks", () => {
  it("lists each task with its own text, state, depth and heading", () => {
    expect(readTasks(article(PLAN))).toEqual([
      { index: 0, text: "Scan the tasks", done: true, depth: 0, heading: "Phase 1" },
      { index: 1, text: "Count nested ones", done: false, depth: 1, heading: "Phase 1" },
      { index: 2, text: "Show the menu", done: false, depth: 0, heading: "Phase 2" },
    ]);
  });

  it("numbers tasks as taskBoxes finds them", () => {
    const el = article(PLAN);
    const boxes = taskBoxes(el);
    for (const task of readTasks(el)) expect(boxes[task.index]?.closest("li")?.textContent?.replace(/\s+/g, " ")).toContain(task.text);
  });

  it("has no heading for tasks above the first one", () => {
    expect(readTasks(article('<ul><li><input type="checkbox"> First</li></ul>'))[0]?.heading).toBeNull();
  });
});
