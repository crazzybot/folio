import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const url = () => process.env["FOLIO_E2E_URL"] ?? "";
const dataDir = () => process.env["FOLIO_E2E_DATA"] ?? "";

/**
 * An agent in a review loop on the sample, as its MCP server announces it
 * (core/src/agents.ts): this test's own process stands in for it, so it's
 * alive while the test runs.
 */
async function standInAgent(root: string): Promise<string> {
  const folder = path.join(dataDir(), "agents");
  mkdirSync(folder, { recursive: true });
  const now = new Date();
  const file = path.join(folder, `${process.pid}.json`);
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      pid: process.pid,
      root,
      client: "Claude Code",
      state: "waiting",
      since: now.toISOString(),
      until: new Date(now.getTime() + 10 * 60_000).toISOString(),
      updated: now.toISOString(),
    }),
  );
  return folder;
}

test("a tab has no agent panel or workspace menu", async ({ page }) => {
  await page.goto(url());
  const status = page.locator("footer");
  await expect(status.getByRole("button", { name: "Messages" })).toBeVisible();
  await expect(status.getByRole("button", { name: /^Agent Panel/ })).toHaveCount(0);
  await expect(status.getByRole("button", { name: /^Workspace: relay/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Open in / })).toHaveCount(0);
});

test("Messages is a pane of the page: a message goes to the agent and stays", async ({ page }) => {
  await page.goto(url());
  // The page puts its API in place once the server has answered its first calls (main.tsx)
  await page.waitForFunction(() => window.markdownApi !== undefined);
  const root = await page.evaluate(async () => (await window.markdownApi?.settings.get())?.workspace ?? "");
  expect(root).not.toBe("");
  const folder = await standInAgent(root);
  // The server finds it, and tells the tab
  await expect.poll(() => page.evaluate(async () => (await window.markdownApi?.agents.list())?.length ?? 0)).toBe(1);

  await page.locator("footer").getByRole("button", { name: "Messages" }).click();
  const pane = page.getByRole("complementary", { name: "Messages" });
  await expect(pane).toBeVisible();
  // Beside the document, which keeps its room: no agent tab in it
  await expect(pane.getByRole("tab")).toHaveCount(0);
  const box = await pane.boundingBox();
  expect(box !== null && box.x > 500).toBe(true);

  await pane.getByRole("textbox", { name: "Message to the agent" }).fill("Hello from the browser");
  await pane.getByRole("textbox", { name: "Message to the agent" }).press("ControlOrMeta+Enter");
  // Sent: the box is empty, and the conversation shows it
  await expect(pane.getByRole("textbox", { name: "Message to the agent" })).toHaveValue("");
  await expect(pane.getByText("Hello from the browser")).toBeVisible();
  // Left for the session to take, as from the desktop
  await expect
    .poll(() => readdirSync(folder).filter((f) => f.startsWith(`${process.pid}.message-`)).map((f) => JSON.parse(readFileSync(path.join(folder, f), "utf8")).text as string))
    .toEqual(["Hello from the browser"]);

  await page.reload();
  await page.locator("footer").getByRole("button", { name: "Messages" }).click();
  await expect(page.getByRole("complementary", { name: "Messages" }).getByText("Hello from the browser")).toBeVisible();

  await page.getByRole("button", { name: "Hide Messages" }).click();
  await expect(page.getByRole("complementary", { name: "Messages" })).toHaveCount(0);
});

test("the settings page has the shared settings, without the desktop's own", async ({ page }) => {
  await page.goto(url());
  await page.locator("footer").getByRole("button", { name: /^Settings/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Read spec-kit and OpenSpec folders as features and changes")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Change…" })).toHaveCount(0);
  // Stored data is the app's: the tab only says where
  await expect(dialog.getByText("See and remove it in the Folio desktop app, under Settings")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Manage…" })).toHaveCount(0);
  await expect(dialog.getByText("Coding agents")).toHaveCount(0);

  // The theme is a shared setting: kept in the data folder's settings.json
  await dialog.getByRole("radio", { name: "Dark" }).click();
  await expect.poll(() => JSON.parse(readFileSync(path.join(dataDir(), "settings.json"), "utf8")).theme as string).toBe("dark");
  await dialog.getByRole("radio", { name: "System" }).click();
});

test("a tab whose token the server doesn't know asks for a new link", async ({ page }) => {
  await page.goto(url());
  const id = new URL(url()).pathname.split("/")[2] ?? "";
  // As after a server restart: the kept token is no longer the workspace's
  await page.evaluate((key) => sessionStorage.setItem(key, "stale"), `folio.token.${id}`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "This Folio tab has expired" })).toBeVisible();
  await expect(page.getByText("Run /folio:open in your coding agent")).toBeVisible();
});
