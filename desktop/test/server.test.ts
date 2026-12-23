import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FoundServer } from "../../packages/core/src/serverClient";
import { bundledVersion, ServerClient, serverCommand, serverEvent, serverScript, trashable } from "../src/server";
import type { ServerEvent } from "../src/server";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A stand-in for the Folio server on a socket: it answers `GET /hold` and never ends it, as the server does. */
async function fakeServer(dir: string, name = "server.sock") {
  const socket = process.platform === "win32" ? `\\\\.\\pipe\\folio-test-${process.pid}-${name}` : path.join(dir, name);
  const held: http.ServerResponse[] = [];
  /** The version header of each `POST /shutdown`; the server goes after answering. */
  const shutdowns: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/shutdown") {
      shutdowns.push(req.headers["x-folio-version"] as string | undefined);
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
      setImmediate(() => {
        server.closeAllConnections();
        server.close();
      });
      return;
    }
    if (req.url !== "/hold") {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200);
    res.write("{}\n");
    held.push(res);
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  const found: FoundServer = { version: 1, pid: process.pid, serverVersion: "0.0.1", port: 0, socket, startedAt: "", apiVersion: 2, older: false };
  return {
    found,
    held,
    shutdowns,
    /** The connections open now. */
    connections: () => new Promise<number>((resolve) => server.getConnections((_err, n) => resolve(n))),
    /** The server goes, as on a restart: its connections close. */
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let dir = "";
const clients: ServerClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.close();
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

describe("the app's server client", () => {
  it("runs the app's own copy of the server, in a process of its own", () => {
    expect(serverScript(true, "/Applications/Folio.app/Contents/Resources", "/x/app.asar")).toBe(
      path.join("/Applications/Folio.app/Contents/Resources", "server", "folio-mcp.mjs"),
    );
    expect(serverScript(false, "/unused", "/repo/desktop")).toBe(path.join("/repo", "packages", "mcp", "dist", "folio-mcp.mjs"));
    // Forked by the app, not run detached as Node: its executable can't be
    const forked: [string, string[], string][] = [];
    const command = serverCommand("/s/folio-mcp.mjs", (script, args, log) => forked.push([script, args, log]));
    expect(command.script).toBe("/s/folio-mcp.mjs");
    command.start?.(["serve", "--data-dir", "/d"], "/d/logs/server.log");
    expect(forked).toEqual([["/s/folio-mcp.mjs", ["serve", "--data-dir", "/d"], "/d/logs/server.log"]]);
  });

  it("holds a connection to the server while the app runs, and lets go at quit", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const server = await fakeServer(dir);
    const connected: FoundServer[] = [];
    const client = new ServerClient({ dataDir: dir, command: serverCommand("x", () => {}), ensure: () => Promise.resolve(server.found), onConnected: (s) => connected.push(s) });
    clients.push(client);
    expect(await client.connect()).toBe(server.found);
    expect(connected).toEqual([server.found]);
    expect(await server.connections()).toBe(1);
    client.close();
    await sleep(100);
    expect(await server.connections()).toBe(0);
    await server.stop();
  });

  it("connects again when the server goes, to the one started anew", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const first = await fakeServer(dir, "one.sock");
    const second = await fakeServer(dir, "two.sock");
    let current = first;
    const connected: string[] = [];
    const client = new ServerClient({
      dataDir: dir,
      command: serverCommand("x", () => {}),
      ensure: () => Promise.resolve(current.found),
      onConnected: (s) => connected.push(s.socket),
      retryMs: 50,
    });
    clients.push(client);
    await client.connect();
    current = second;
    await first.stop();
    await sleep(300);
    expect(connected).toEqual([first.found.socket, second.found.socket]);
    expect(await second.connections()).toBe(1);
    client.close();
    await second.stop();
  });

  it("opens the folder /folio:open names, told on its held request", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const server = await fakeServer(dir);
    const events: ServerEvent[] = [];
    const client = new ServerClient({ dataDir: dir, command: serverCommand("x", () => {}), ensure: () => Promise.resolve(server.found), onEvent: (e) => events.push(e) });
    clients.push(client);
    await client.connect();
    const root = path.join(dir, "project");
    // Split across writes, and with lines it doesn't know
    server.held[0]?.write(`{"event":"open","ro`);
    server.held[0]?.write(`ot":${JSON.stringify(root)}}\n{"event":"later"}\n`);
    await sleep(100);
    expect(events).toEqual([{ event: "open", root }]);
    client.close();
    await server.stop();
  });

  it("takes only an absolute folder from an event", () => {
    expect(serverEvent(`{"event":"open","root":"relative/x"}`)).toBeNull();
    expect(serverEvent("not json")).toBeNull();
    expect(serverEvent(`{"held":true}`)).toBeNull();
  });

  it("says why it couldn't connect, and the app goes on", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const errors: string[] = [];
    const client = new ServerClient({
      dataDir: dir,
      command: serverCommand("x", () => {}),
      ensure: () => Promise.reject(new Error("The Folio server didn't start")),
      onError: (e) => errors.push(e.message),
    });
    clients.push(client);
    expect(await client.connect()).toBeNull();
    expect(errors).toEqual(["The Folio server didn't start"]);
  });
});

describe("the server's trash events", () => {
  it("reads a folder to trash", () => {
    expect(serverEvent('{"event":"trash","id":"a1","folder":"/home/.folio/removing-12-ab/marks"}')).toEqual({
      event: "trash",
      id: "a1",
      folder: "/home/.folio/removing-12-ab/marks",
    });
    expect(serverEvent('{"event":"trash","id":"a1","folder":"relative"}')).toBeNull();
  });

  it("trashes only what Stored data set aside in the data folder", () => {
    const data = path.join(os.tmpdir(), "folio-data");
    expect(trashable(data, path.join(data, "removing-12-ab", "marks"))).toBe(true);
    expect(trashable(data, path.join(data, "removing-12-ab"))).toBe(false);
    expect(trashable(data, path.join(data, "marks"))).toBe(false);
    expect(trashable(data, path.join(data, "removing-12-ab", "..", "..", "Documents"))).toBe(false);
    expect(trashable(data, path.join(os.homedir(), "Documents"))).toBe(false);
  });

  it("reads its copy's version from beside the script", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const script = path.join(dir, "folio-mcp.mjs");
    expect(bundledVersion(script)).toBe("0.0.0");
    writeFileSync(path.join(dir, "version.json"), `{"version":"0.13.0"}\n`);
    expect(bundledVersion(script)).toBe("0.13.0");
  });

  it("restarts the server: asks it to exit, naming its version, and connects to the new one at once", async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "folio-desk-server-"));
    const first = await fakeServer(dir, "one.sock");
    const second = await fakeServer(dir, "two.sock");
    let current = first;
    const connected: string[] = [];
    const client = new ServerClient({
      dataDir: dir,
      command: serverCommand("x", () => {}),
      clientVersion: "0.13.0",
      ensure: () => Promise.resolve(current.found),
      onConnected: (s) => connected.push(s.socket),
      // Longer than the test: the restart doesn't wait for a retry
      retryMs: 60_000,
    });
    clients.push(client);
    await client.connect();
    current = second;
    expect(await client.restart()).toBe(second.found);
    expect(first.shutdowns).toEqual(["0.13.0"]);
    expect(connected).toEqual([first.found.socket, second.found.socket]);
    await sleep(50);
    expect(await second.connections()).toBe(1);
    client.close();
    await second.stop();
  });
});
