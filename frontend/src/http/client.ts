/**
 * client.ts — Calls to the Folio server's API for the tab's workspace
 * (packages/mcp/src/serve/api.ts), with its token.
 */

import type { TabWorkspace } from "./tab";

/** The header the token goes in (packages/mcp/src/serve/security.ts). */
const TOKEN_HEADER = "x-folio-token";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiClient {
  /** `method route` under the workspace's API; resolves to the JSON answered, or undefined for none. */
  call<T>(method: string, route: string, body?: unknown): Promise<T>;
  /** The headers a call to this workspace carries. */
  headers(): Record<string, string>;
  /** Where the workspace's routes are: `/api/w/<id>/`. */
  base: string;
}

/** `origin`: the server's, for a page it didn't serve (the desktop app's); a tab's own by default. */
export function apiClient(tab: TabWorkspace, fetcher: typeof fetch = (...args) => fetch(...args), origin = ""): ApiClient {
  const base = `${origin}/api/w/${tab.id}/`;
  const headers = () => ({ [TOKEN_HEADER]: tab.token });
  return {
    base,
    headers,
    async call<T>(method: string, route: string, body?: unknown): Promise<T> {
      const response = await fetcher(base + route, {
        method,
        headers: { ...headers(), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      const parsed: unknown = text === "" ? undefined : JSON.parse(text);
      if (!response.ok) {
        const message = typeof parsed === "object" && parsed !== null && "error" in parsed ? String((parsed as { error: unknown }).error) : response.statusText;
        throw new ApiError(response.status, message);
      }
      return parsed as T;
    },
  };
}
