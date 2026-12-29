import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const url = () => {
  const value = process.env["FOLIO_E2E_URL"];
  if (value === undefined) throw new Error("No FOLIO_E2E_URL: run through playwright.config.ts");
  return value;
};

/** The page's errors, collected for the test to check at its end. */
function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const viewer = (page: Page) => page.getByRole("article", { name: "Rendered markdown" });

test("the sample opens, with its documents and the agent's notes", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto(url());
  await expect(page.getByRole("treeitem", { name: /README\.md/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /^docs .*question from the agent/ })).toBeVisible();
  await expect(viewer(page).getByRole("heading", { level: 1 })).toHaveText("Relay");
  // The token left the address bar
  expect(page.url()).not.toContain("token=");
  expect(errors).toEqual([]);
});

test("a link opens its document, and a reload stays on it", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto(url());
  await viewer(page).getByRole("link", { name: "ADR 0001" }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f]{16}\/doc\//);
  const title = await viewer(page).getByRole("heading", { level: 1 }).textContent();
  await page.reload();
  await expect(viewer(page).getByRole("heading", { level: 1 })).toHaveText(title ?? "");
  expect(errors).toEqual([]);
});

test("a note on a document is kept, and still there after a reload", async ({ page }) => {
  await page.goto(url());
  await page.getByRole("button", { name: "Note on this document" }).click();
  const dialog = page.getByRole("dialog", { name: "Note on this document" });
  await dialog.locator("textarea").fill("Checked in the browser.");
  await dialog.getByRole("button", { name: "Save" }).click();
  const note = () => page.getByText("Checked in the browser.").filter({ visible: true });
  await expect(note()).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Send review notes: 1 not sent yet" })).toBeVisible();

  await page.reload();
  await expect(note()).toHaveCount(1);
});

test("a document edited on disk is shown as it is now, in place", async ({ page }) => {
  await page.goto(url());
  await page.waitForFunction(() => window.markdownApi !== undefined);
  const root = await page.evaluate(async () => (await window.markdownApi?.settings.get())?.workspace ?? "");
  const file = path.join(root, "README.md");
  const original = readFileSync(file, "utf8");
  // The server remembers the document shown last, by the tests before this one
  const item = page.getByRole("treeitem", { name: /README\.md/ });
  await item.click();
  const heading = viewer(page).getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Relay");
  try {
    writeFileSync(file, original.replace(/^# Relay$/m, "# Relay, edited"));
    await expect(heading).toHaveText("Relay, edited");
    // The list and the read records follow, without a reload
    await expect(item).toContainText("Relay, edited");
    await expect(page.getByRole("button", { name: "Mark as Read" })).toBeVisible();
  } finally {
    writeFileSync(file, original);
  }
});
