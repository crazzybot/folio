import { describe, expect, it, vi } from "vitest";
import { ApiError, apiClient } from "./client";

const tab = { id: "0123456789abcdef", token: "secret", base: "/w/0123456789abcdef" };

describe("apiClient", () => {
  it("calls the workspace's routes with its token, and parses the answer", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([{ id: "a" }]), { status: 200 }));
    const client = apiClient(tab, fetcher);
    await expect(client.call("GET", "documents")).resolves.toEqual([{ id: "a" }]);
    expect(fetcher).toHaveBeenCalledWith("/api/w/0123456789abcdef/documents", { method: "GET", headers: { "x-folio-token": "secret" } });
  });

  it("sends a body as JSON, and resolves undefined for no content", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiClient(tab, fetcher).call("POST", "reads/x", { sha1: "s" })).resolves.toBeUndefined();
    expect(fetcher.mock.calls[0]?.[1]).toEqual({
      method: "POST",
      headers: { "x-folio-token": "secret", "content-type": "application/json" },
      body: '{"sha1":"s"}',
    });
  });

  it("rejects with the server's error and status", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: "No such document" }), { status: 404 }));
    const error = await apiClient(tab, fetcher).call("GET", "documents/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, message: "No such document" });
  });
});
