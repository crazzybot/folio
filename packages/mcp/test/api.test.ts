import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stableId } from "../../core/src/scanner";
import { png } from "../../core/test/fixtures";
import { callSocket } from "../src/serve/client";
import { Daemon } from "../src/serve/daemon";

const FIXTURE = path.join(__dirname, "..", "..", "..", "tests", "fixtures", "workspace");
const PLAIN = stableId("docs/plain.md");
const highlight = { color: "yellow", quote: { exact: "No headings", prefix: "", suffix: " here." }, position: { start: 0, end: 11 } };

let dataDir = "";
let daemon: Daemon;
let base = "";
let token = "";
let id = "";

/** A call to the API over TCP, as a tab makes it. */
async function api(method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { "x-folio-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? undefined : JSON.parse(text) };
}
const w = (route: string) => `/api/w/${id}/${route}`;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fa-"));
  // A copy, in a git repository: the fixture itself is in Folio's
  const root = path.join(dataDir, "workspace");
  cpSync(FIXTURE, root, { recursive: true });
  const run = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  run("init", "-q", "-b", "main");
  run("-c", "user.email=t@example.com", "-c", "user.name=T", "add", ".");
  run("-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "-m", "Fixture");
  writeFileSync(path.join(root, "docs", "plain.md"), "No headings here.\nSecond line.\n\nA change.\n");
  daemon = new Daemon({ dataDir, settings: () => ({}) });
  await daemon.start();
  base = `http://127.0.0.1:${daemon.info?.port}`;
  const opened = await callSocket<{ id: string; token: string }>(daemon.files.socket, "POST", "/w", { root });
  ({ id, token } = opened.body);
});

afterAll(async () => {
  daemon.stop(false);
  await new Promise((resolve) => setTimeout(resolve, 50));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("documents", () => {
  it("lists, reads and searches", async () => {
    const list = await api("GET", w("documents"));
    expect(list.status).toBe(200);
    expect((list.body as { location: string }[]).map((d) => d.location)).toContain("docs/plain.md");
    const content = await api("GET", w(`documents/${PLAIN}`));
    expect(content.body).toMatchObject({ id: PLAIN, content: "No headings here.\nSecond line.\n\nA change.\n" });
    expect((await api("GET", w("search?q=Second%20line"))).body).toEqual(expect.arrayContaining([expect.objectContaining({ id: PLAIN })]));
    expect((await api("GET", w("attachments"))).body).toContain("attachments/pixel.png");
    expect((await api("GET", w("documents/nope"))).status).toBe(404);
    expect((await api("GET", w("documents/%E0%A4%A"))).status).toBe(400);
    expect((await api("GET", w("nothing"))).status).toBe(404);
  });
});

describe("the Files tab", () => {
  it("lists a folder, reads a file and finds one", async () => {
    const list = await api("GET", w("files"));
    expect(list.status).toBe(200);
    expect(list.body).toEqual(expect.arrayContaining([{ name: "docs", location: "docs", kind: "folder" }]));
    expect((await api("GET", w("files?folder=docs"))).body).toEqual(expect.arrayContaining([expect.objectContaining({ location: "docs/plain.md", kind: "file" })]));
    expect((await api("GET", w("files/content?path=docs%2Fplain.md"))).body).toMatchObject({ kind: "text", text: expect.stringContaining("No headings") });
    expect((await api("GET", w("files/find?q=plain"))).body).toMatchObject({ files: expect.arrayContaining([expect.objectContaining({ location: "docs/plain.md" })]), more: false });
    expect((await api("GET", w("files?folder=.."))).status).toBe(404);
    expect((await api("GET", w("files/content?path=..%2Fserver.json"))).status).toBe(404);
  });

  it("needs the token, and to be asked for a secret", async () => {
    for (const route of ["files", "files/content?path=docs%2Fplain.md", "files/find?q=plain"]) {
      expect((await api("GET", w(route), undefined, { "x-folio-token": "wrong" })).status).toBe(401);
    }
    writeFileSync(path.join(dataDir, "workspace", ".env"), "TOKEN=1");
    const kept = await api("GET", w("files/content?path=.env"));
    expect(kept.body).toMatchObject({ kind: "secret" });
    expect(JSON.stringify(kept.body)).not.toContain("TOKEN");
    expect((await api("GET", w("files/content?path=.env&show=1"))).body).toMatchObject({ kind: "text", text: "TOKEN=1" });
  });
});

describe("workspace files", () => {
  const file = (location: string) => fetch(`${base}/w/${id}/@workspace/${location}`);

  it("serves the workspace's images, and nothing out of it", async () => {
    const pixel = await file("attachments/pixel.png");
    expect(pixel.status).toBe(200);
    expect(pixel.headers.get("content-type")).toBe("image/png");
    expect(pixel.headers.get("content-security-policy")).toContain("sandbox");
    expect((await file("..%2F..%2Fsecret.png")).status).toBe(404);
    expect((await file("attachments/..%2F..%2Fsecret.png")).status).toBe(404);
    expect((await file("node_modules/pkg/skipped.png")).status).toBe(404);
    expect((await file("docs/plain.md")).status).toBe(404);
    expect((await fetch(`${base}/w/0000000000000000/@workspace/attachments/pixel.png`)).status).toBe(404);
    // Another site's page, by an <img>
    expect((await fetch(`${base}/w/${id}/@workspace/attachments/pixel.png`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });
});

describe("reads", () => {
  it("marks read and unread, a folder, and keeps the text read", async () => {
    const { sha1 } = (await api("GET", w(`documents/${PLAIN}`))).body as { sha1: string };
    expect((await api("POST", w(`reads/${PLAIN}`), { sha1 })).status).toBe(204);
    const reads = (await api("GET", w("reads"))).body as { docId: string; read: unknown }[];
    expect(reads.find((r) => r.docId === PLAIN)?.read).not.toBeNull();
    expect((await api("GET", w(`reads/${PLAIN}/snapshot`))).body).toEqual({ text: "No headings here.\nSecond line.\n\nA change.\n" });
    expect((await api("DELETE", w(`reads/${PLAIN}`))).status).toBe(204);
    expect((await api("POST", w("reads/folder"), { folder: "docs" })).status).toBe(204);
    expect((await api("POST", w("reads/folder"), { folder: 3 })).status).toBe(400);
    expect((await api("POST", w("reads/folder"), [1])).status).toBe(400);
  });
});

describe("marks", () => {
  it("adds, changes, replies to, sends and deletes a highlight", async () => {
    const added = await api("POST", w(`marks/${PLAIN}/highlights`), { ...highlight, note: "Why?" });
    expect(added.status).toBe(200);
    const h = (added.body as { id: string }).id;
    expect((await api("PATCH", w(`marks/${PLAIN}/highlights/${h}`), { color: "green" })).body).toMatchObject({ color: "green" });
    const listed = (await api("GET", w("marks"))).body as { documents: { docId: string; highlights: { id: string }[] }[] };
    expect(listed.documents.find((d) => d.docId === PLAIN)?.highlights.map((x) => x.id)).toEqual([h]);

    const round = (await api("POST", w("marks/send"), { docs: [{ docId: PLAIN, highlightIds: [h] }], markSent: true })).body as { roundId: string };
    expect(round.roundId).toMatch(/\w/);
    expect((await api("POST", w("marks/unsend"), { round })).status).toBe(204);

    const replied = (await api("POST", w(`marks/${PLAIN}/replies`), { highlightId: h, text: "More" })).body as { replies: { id: string }[] };
    const reply = replied.replies[0]?.id ?? "";
    expect((await api("PATCH", w(`marks/${PLAIN}/replies/${reply}`), { highlightId: h, text: "More, please" })).status).toBe(200);
    expect((await api("DELETE", w(`marks/${PLAIN}/replies/${reply}?highlight=${h}`))).status).toBe(200);
    expect((await api("POST", w(`marks/${PLAIN}/seen`), { highlightId: h })).status).toBe(204);
    expect((await api("DELETE", w(`marks/${PLAIN}/highlights/${h}`))).status).toBe(204);
  });

  it("keeps bookmarks and the document's note", async () => {
    const bookmark = (await api("POST", w(`marks/${PLAIN}/bookmarks`), { heading: null })).body as { id: string };
    expect((await api("DELETE", w(`marks/${PLAIN}/bookmarks/${bookmark.id}`))).status).toBe(204);
    expect((await api("PUT", w(`marks/${PLAIN}/note`), { text: "Overall", requestedStatus: null })).body).toMatchObject({ note: { text: "Overall" } });
    expect((await api("DELETE", w(`marks/${PLAIN}/note`))).status).toBe(204);
  });

  it("refuses what the IPC handlers refuse", async () => {
    expect((await api("POST", w(`marks/${PLAIN}/highlights`), { color: "nope" })).status).toBe(400);
    expect((await api("DELETE", w(`marks/${PLAIN}/highlights/zzz`))).status).toBe(404);
    expect((await api("POST", w("marks/send"), { docs: "all" })).status).toBe(400);
    expect((await api("POST", w("marks/forget"), { recordId: "0".repeat(40) })).status).toBe(404);
    expect((await api("POST", w("marks/relink"), { recordId: 1, docId: PLAIN })).status).toBe(404);
    expect((await api("POST", w(`marks/${stableId("../outside.md")}/highlights`), highlight)).status).toBe(404);
  });
});

describe("requests and agents", () => {
  it("lists them, and sends nothing without a session", async () => {
    expect((await api("GET", w("requests"))).body).toEqual([]);
    expect((await api("GET", w("agents"))).body).toEqual([]);
    expect((await api("POST", w("requests"), { text: "Hi", to: [1] })).body).toEqual({ request: null });
    expect((await api("POST", w("requests"), { text: "" })).status).toBe(400);
    expect((await api("POST", w("requests/seen"), { ids: [] })).status).toBe(204);
    expect((await api("POST", w("requests/remove"), { ids: "x" })).status).toBe(400);
  });
});

describe("git", () => {
  it("reads the repository, this round and a document's last commit", async () => {
    const { state } = (await api("GET", w("git"))).body as { state: { repositories: { branch: string; location: string }[] } };
    expect(state.repositories[0]?.branch).toBe("main");
    const { round } = (await api("GET", w("git/round?location="))).body as { round: { documents: { location: string }[] } };
    expect(round.documents.map((d) => d.location)).toEqual(["docs/plain.md"]);
    expect((await api("GET", w("git/round?location=elsewhere"))).body).toEqual({ round: null });
    expect((await api("GET", w(`git/last-commit/${PLAIN}`))).body).toMatchObject({ commit: { subject: "Fixture" } });
  });
});

describe("screenshots", () => {
  const upload = (body: Buffer | string, headers: Record<string, string> = { "x-folio-token": token }) =>
    fetch(`${base}${w("images")}`, { method: "POST", headers: { "content-type": "image/png", ...headers }, body: new Uint8Array(Buffer.from(body as string)) });

  it("keeps an image, gives it back, and puts it on a note", async () => {
    const kept = await upload(png(800, 600));
    expect(kept.status).toBe(200);
    const image = (await kept.json()) as { sha1: string };
    expect(image).toMatchObject({ type: "png", width: 800, height: 600 });
    const got = await fetch(`${base}${w(`images/${image.sha1}`)}`, { headers: { "x-folio-token": token } });
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await got.arrayBuffer()).equals(png(800, 600))).toBe(true);

    const added = (await api("POST", w(`marks/${PLAIN}/highlights`), highlight)).body as { id: string };
    const noted = await api("PATCH", w(`marks/${PLAIN}/highlights/${added.id}`), { note: "Look", images: [image] });
    expect(noted.body).toMatchObject({ note: "Look", images: [image] });
    const replied = await api("POST", w(`marks/${PLAIN}/replies`), { highlightId: added.id, text: "And here", images: [image] });
    expect(replied.body).toMatchObject({ replies: [{ text: "And here", images: [image] }] });
    expect((await api("GET", w("marks"))).body).toMatchObject({ imagesFolder: path.join(dataDir, "images") });
    await api("DELETE", w(`marks/${PLAIN}/highlights/${added.id}`));
  });

  it("refuses one without the token, too large, or that isn't a PNG or JPEG", async () => {
    expect((await upload(png(800, 600), {})).status).toBe(401);
    expect((await fetch(`${base}${w(`images/${"a".repeat(40)}`)}`)).status).toBe(401);
    expect((await upload('<svg xmlns="http://www.w3.org/2000/svg"/>')).status).toBe(400);
    expect((await upload(Buffer.concat([png(10, 10), Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(413);
    expect((await api("GET", w(`images/${"a".repeat(40)}`))).status).toBe(404);
    expect((await api("GET", w("images/..%2Fmarks"))).status).toBe(404);
  });
});
