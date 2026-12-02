// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StatusChange } from "../../../packages/core/src/metadata";
import ChangesBanner from "./ChangesBanner";

function render(statusChange: StatusChange | null): string {
  const text = renderToStaticMarkup(
    <ChangesBanner
      readAt="2026-11-03T09:00:00Z"
      baseline={false}
      changes={null}
      statusChange={statusChange}
      unread
      onOpenSection={() => {}}
      onMarkRead={() => {}}
      onClose={() => {}}
    />,
  );
  // The words as read, without the markup
  const div = document.createElement("div");
  div.innerHTML = text;
  return div.textContent ?? "";
}

describe("ChangesBanner", () => {
  it("says how the status changed", () => {
    expect(render({ from: "proposed", to: "accepted" })).toContain("· Status: proposed → accepted");
  });

  it("says none for a status added or removed", () => {
    expect(render({ from: null, to: "draft" })).toContain("Status: none → draft");
    expect(render({ from: "draft", to: null })).toContain("Status: draft → none");
  });

  it("says nothing of the status when it didn't change", () => {
    expect(render(null)).not.toContain("Status:");
  });
});
