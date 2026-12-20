import type React from "react";
import type { ExtraProps } from "react-markdown";

/**
 * A task's checkbox, with `checked` always given. remark-gfm leaves it out
 * for an open task, and React doesn't clear a box when the prop goes away:
 * a box reused on a live reload (a done list above shrinking to a line)
 * would stay ticked.
 */
export default function TaskCheckbox({
  node: _node,
  checked,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & ExtraProps): React.ReactElement {
  return <input {...rest} checked={checked === true} readOnly />;
}
