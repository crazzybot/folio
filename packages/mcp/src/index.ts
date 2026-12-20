/**
 * index.ts — `folio-mcp`: Folio's MCP server over stdio, started by the
 * agent (Claude Code, Cursor, Codex…) in the project it works on.
 *
 *   folio-mcp [--root <folder>] [--data-dir <folder>]
 *   folio-mcp wait --session <pid> --since <time> [--root …] [--data-dir …] [--client <name>]
 *   folio-mcp serve [--sample] [--data-dir <folder>]
 *
 * The root defaults to the working directory the agent starts it in. The
 * tools call the agent's session on the Folio server (remote.ts), started
 * if none runs; without one, they work over the files in ~/.folio, as the
 * app does.
 *
 * `wait` is the background wait (wait.ts).
 *
 * `serve` runs the Folio server (serve/daemon.ts), one per user: the clients
 * that need it start it, detached; it exits once it has had no client for
 * ten minutes.
 */

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { parseArgs } from "node:util";
import { defaultDataDir } from "../../core/src/marks";
import { Folio } from "./folio";
import { writeLauncher } from "./launcher";
import { AgentFolio, RemoteFolio } from "./remote";
import { serve } from "./serve/daemon";
import { createServer } from "./server";
import { BACKGROUND_WAIT_MS, waitForSend, waitLine } from "./wait";

const USAGE = `Usage: folio-mcp [--root <folder>] [--data-dir <folder>]

Folio's MCP server: gives a coding agent the review notes you left in Folio
on the Markdown documents under the root, and keeps its replies.

  --root <folder>      The documents' folder (default: the working directory)
  --data-dir <folder>  Where Folio keeps marks (default: ~/.folio)

folio-mcp wait --session <pid> --since <time> [--root …] [--data-dir …] [--client <name>]

Waits in the background for notes sent to the server session <pid>, and
exits with one line for the agent. folio_background_wait gives the command.

folio-mcp serve [--sample] [--data-dir <folder>]

Runs the Folio server, which serves Folio's UI to the browser. Started on
its own when needed; it exits after ten minutes with no client.

  --sample             Also open a copy of a sample project, and print its link
`;

async function main(): Promise<void> {
  // A wait from another version of the launcher may pass flags this one
  // doesn't know: ignored, not an error (background-wait.md)
  const waiting = process.argv[2] === "wait";
  const serving = process.argv[2] === "serve";
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      allowPositionals: true,
      strict: !waiting,
      options: {
        root: { type: "string" },
        "data-dir": { type: "string" },
        session: { type: "string" },
        since: { type: "string" },
        client: { type: "string" },
        "timeout-seconds": { type: "string" },
        "idle-seconds": { type: "string" },
        sample: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }));
    if (!waiting && positionals.length > (serving ? 1 : 0)) throw new Error(`Unknown command: ${positionals.join(" ")}`);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (values["help"] === true) {
    process.stdout.write(USAGE);
    return;
  }
  const flag = (name: keyof typeof values): string | undefined => {
    const value = values[name];
    return typeof value === "string" ? value : undefined;
  };
  if (serving) {
    // For tests: a shorter idle time
    const idle = Number(flag("idle-seconds"));
    await serve(flag("data-dir") ?? defaultDataDir(), {
      idleMs: Number.isFinite(idle) && idle > 0 ? idle * 1000 : undefined,
      sample: values["sample"] === true,
    });
    return;
  }
  if (waiting) {
    await backgroundWait({
      root: flag("root"),
      "data-dir": flag("data-dir"),
      session: flag("session"),
      since: flag("since"),
      client: flag("client"),
      "timeout-seconds": flag("timeout-seconds"),
    });
    return;
  }
  const dataDir = flag("data-dir") ?? defaultDataDir();
  const root = flag("root") ?? process.cwd();
  // This very process's node and bundle start the server: the newest client's version
  const command = { node: process.execPath, script: process.argv[1] ?? "folio-mcp" };
  const folio = new AgentFolio(new RemoteFolio({ root, dataDir, command }), () => new Folio({ root, dataDir }));
  // The presence file says a session is waiting: it goes with the session.
  // Signals otherwise end the process without the exit event
  process.on("exit", () => folio.leave());
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => process.exit(0));
  // The background wait's launcher, for this server's node and script
  const launcher = process.argv[1] === undefined ? null : await writeLauncher(dataDir, process.execPath, process.argv[1]);
  // One server for the connection: the agent keeps it for its session
  serveStdio(() => createServer(folio, { launcher }));
}

interface WaitArgs {
  root?: string | undefined;
  "data-dir"?: string | undefined;
  session?: string | undefined;
  since?: string | undefined;
  client?: string | undefined;
  "timeout-seconds"?: string | undefined;
}

/** `folio-mcp wait`: one line on stdout for the agent, then exit. */
async function backgroundWait(args: WaitArgs): Promise<void> {
  const session = Number(args.session);
  const since = args.since ?? "";
  if (!Number.isInteger(session) || session <= 0 || Number.isNaN(Date.parse(since))) {
    process.stderr.write(`wait needs --session <pid> and --since <time>\n\n${USAGE}`);
    process.exit(2);
  }
  // Stopped by the agent (the user stopped the loop): no longer waiting in the app
  const abort = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => abort.abort());
  const result = await waitForSend({
    root: args.root ?? process.cwd(),
    dataDir: args["data-dir"] ?? defaultDataDir(),
    session,
    since,
    client: args.client ?? "Claude Code",
    timeoutMs: args["timeout-seconds"] === undefined ? BACKGROUND_WAIT_MS : Number(args["timeout-seconds"]) * 1000,
    signal: abort.signal,
  });
  const line = waitLine(result, since, abort.signal.aborted);
  if (line !== null) process.stdout.write(`${line}\n`);
  process.exit(0);
}

void main();
