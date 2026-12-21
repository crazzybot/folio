/**
 * serverProxy.mjs — Live reload (`npm run dev`) for the desktop app: the
 * window's page comes from Vite on http://localhost:3000, an origin the
 * Folio server refuses, so its calls to the server's API go to Vite, which
 * forwards them to the server running now as a same-origin request of the
 * server's own. The server's rules don't change; this runs only in Vite's
 * dev server (docs/design/folio-server.md, The desktop app).
 */

import { readFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

/** The running server's port, from server.json; null without one. */
/** @param {string} dataDir @returns {number | null} */
export function serverPort(dataDir) {
  try {
    const info = JSON.parse(readFileSync(path.join(dataDir, "server.json"), "utf8"));
    return typeof info.port === "number" ? info.port : null;
  } catch {
    return null;
  }
}

/** The request's headers as the server's own page would send them. */
/** @param {import("node:http").IncomingHttpHeaders} headers @param {number} port */
export function forwardedHeaders(headers, port) {
  const host = `127.0.0.1:${port}`;
  const out = { ...headers, host };
  if (out.origin !== undefined) out.origin = `http://${host}`;
  if (out["sec-fetch-site"] !== undefined) out["sec-fetch-site"] = "same-origin";
  delete out.referer;
  return out;
}

/** `/api/…` on Vite's dev server, forwarded to the Folio server in `dataDir` (~/.folio by default). */
/** @returns {import("vite").Plugin} */
export function folioServerProxy(dataDir = path.join(os.homedir(), ".folio")) {
  return {
    name: "folio-server-proxy",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/", (req, res) => {
        const port = serverPort(dataDir);
        if (port === null) {
          res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: "No Folio server running" }));
          return;
        }
        const upstream = http.request(
          { host: "127.0.0.1", port, method: req.method, path: `/api/${req.url?.replace(/^\//, "") ?? ""}`, headers: forwardedHeaders(req.headers, port) },
          (answer) => {
            res.writeHead(answer.statusCode ?? 502, answer.headers);
            // Streams too: the events' answer never ends
            answer.pipe(res);
          },
        );
        upstream.on("error", (err) => {
          if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: err.message }));
        });
        res.on("close", () => upstream.destroy());
        req.pipe(upstream);
      });
    },
  };
}
