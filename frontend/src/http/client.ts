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
    this.name = "ApiError";
  }
}

export interface ApiClient {
  /** `method route` under the workspace's API; resolves to the JSON answered, or undefined for none. */
  call<T>(method: string, route: string, body?: unknown): Promise<T>;
  /** Send `body` as it is, not as JSON; resolves to the JSON answered. */
  upload<T>(route: string, body: Blob): Promise<T>;
  /** `GET route` as bytes. */
  bytes(route: string): Promise<Blob>;
  /** The headers a call to this workspace carries. */
  headers(): Record<string, string>;
  /** Where the workspace's routes are: `/api/w/<id>/`. */
  base: string;
}

/** `origin`: the server's, for a page it didn't serve (the desktop app's); a tab's own by default. */
export function apiClient(tab: TabWorkspace, fetcher: typeof fetch = (...args) => fetch(...args), origin = ""): ApiClient {
  const base = `${origin}/api/w/${tab.id}/`;
  const headers = () => ({ [TOKEN_HEADER]: tab.token });
  /** A response's JSON, or undefined for none; rejects with the server's error. */
  const answer = async (response: Response): Promise<unknown> => {
    const text = await response.text();
    const parsed: unknown = text === "" ? undefined : JSON.parse(text);
    if (!response.ok) {
      const message = typeof parsed === "object" && parsed !== null && "error" in parsed ? String((parsed as { error: unknown }).error) : response.statusText;
      throw new ApiError(response.status, message);
    }
    return parsed;
  };
  return {
    base,
    headers,
    async call<T>(method: string, route: string, body?: unknown): Promise<T> {
      const response = await fetcher(base + route, {
        method,
        headers: { ...headers(), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return (await answer(response)) as T;
    },
    async upload<T>(route: string, body: Blob): Promise<T> {
      return (await answer(await fetcher(base + route, { method: "POST", headers: { ...headers(), "content-type": body.type }, body }))) as T;
    },
    async bytes(route: string): Promise<Blob> {
      const response = await fetcher(base + route, { headers: headers() });
      if (!response.ok) await answer(response);
      return response.blob();
    },
  };
}
