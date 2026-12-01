/**
 * taskList.ts — The tasks of the rendered document, for the header's task
 * menu (docs/design/task-progress.md): read from the checkboxes on screen,
 * so the menu lists what the reader sees, in the same order.
 */

/** A task in the menu: its text, whether it's done, and where it is. */
export interface TaskItem {
  /** Its position among the document's checkboxes (taskBoxes). */
  index: number;
  /** The item's own text, without its nested lists. */
  text: string;
  done: boolean;
  /** 0 for a top-level task, 1 for a task inside another list item, … */
  depth: number;
  /** The heading it's under, if any. */
  heading: string | null;
}

/** The document's task checkboxes (remark-gfm renders each task as one). */
export function taskBoxes(article: HTMLElement): HTMLInputElement[] {
  return [...article.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
}

/** An item's own text: nested lists are tasks (or items) of their own. */
function ownText(item: Element): string {
  const copy = item.cloneNode(true) as Element;
  for (const nested of copy.querySelectorAll("ul, ol, input")) nested.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The tasks in `article`, in document order, each with the heading it's under. */
export function readTasks(article: HTMLElement): TaskItem[] {
  const tasks: TaskItem[] = [];
  let heading: string | null = null;
  // Headings and checkboxes in document order: each task takes the last heading before it
  for (const el of article.querySelectorAll('h1, h2, h3, h4, h5, h6, input[type="checkbox"]')) {
    if (!(el instanceof HTMLInputElement)) {
      heading = (el.textContent ?? "").replace(/\s+/g, " ").trim() || null;
      continue;
    }
    const item = el.closest("li");
    let depth = 0;
    for (
      let li = item?.parentElement?.closest("li") ?? null;
      li !== null && article.contains(li);
      li = li.parentElement?.closest("li") ?? null
    ) {
      depth++;
    }
    tasks.push({
      index: tasks.length,
      text: item === null ? "" : ownText(item),
      done: el.checked,
      depth,
      heading,
    });
  }
  return tasks;
}
