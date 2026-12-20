import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import App from "./App";
import { applyInitialTheme } from "./theme";

/** Render the app; `basename`: a browser tab's `/w/<id>`, under which its routes are. */
export function render(basename?: string): void {
  applyInitialTheme();

  // The live demo is static files on GitHub Pages, which has no fallback to
  // index.html for app URLs in a subfolder: it keeps its routes in the hash
  // (…/demo/#/doc/…), so a reload or a shared link still works. It opens on
  // the sample repository's README.
  const demo = import.meta.env.MODE === "demo";
  if (demo && !window.location.hash.startsWith("#/doc/")) {
    window.history.replaceState(null, "", "#/doc/" + encodeURIComponent(__DEMO_START__));
  }

  const rootEl = document.getElementById("root");
  if (!rootEl) throw new Error("Root element #root not found");

  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      {demo ? (
        <HashRouter>
          <App />
        </HashRouter>
      ) : (
        <BrowserRouter {...(basename === undefined ? {} : { basename })}>
          <App />
        </BrowserRouter>
      )}
    </React.StrictMode>,
  );
}
