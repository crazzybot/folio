import { describe, expect, it, vi } from "vitest";
import { apiClient } from "./client";
import { EventStream } from "./events";
import { serverData } from "./httpApi";
import { withServerData } from "./shell";

type DesktopApi = NonNullable<Window["markdownApi"]>;

describe("the desktop page over the Folio server", () => {
  it("calls the server's origin with the workspace's token", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("[]", { status: 200 }));
    const client = apiClient({ id: "0123456789abcdef", token: "secret", base: "" }, fetcher, "http://127.0.0.1:5123");
    await client.call("GET", "documents");
    expect(fetcher).toHaveBeenCalledWith("http://127.0.0.1:5123/api/w/0123456789abcdef/documents", { method: "GET", headers: { "x-folio-token": "secret" } });
  });

  it("takes the data from the server and keeps the shell's own calls", () => {
    const shellOnly = { showMenu: vi.fn(), openInEditor: vi.fn(), onShowRound: vi.fn(), state: vi.fn() };
    const shell = {
      platform: "darwin",
      listDocuments: vi.fn(),
      git: shellOnly,
      agents: { showMenu: vi.fn(), list: vi.fn() },
      requests: { remove: vi.fn(), onShow: vi.fn(), list: vi.fn() },
      stored: { list: vi.fn() },
      agentPanel: { open: vi.fn() },
    } as unknown as DesktopApi;
    const client = apiClient({ id: "0123456789abcdef", token: "secret", base: "" }, vi.fn<typeof fetch>(), "http://127.0.0.1:5123");
    const data = serverData(client, new EventStream(client));
    const api = withServerData(shell, data);
    expect(api.listDocuments).toBe(data.listDocuments);
    expect(api.marks).toBe(data.marks);
    expect(api.reads).toBe(data.reads);
    expect(api.git.state).toBe(data.git.state);
    expect(api.git.showMenu).toBe(shellOnly.showMenu);
    expect(api.git.onShowRound).toBe(shellOnly.onShowRound);
    expect(api.agents.list).toBe(data.agents.list);
    expect(api.agents.showMenu).toBe(shell.agents.showMenu);
    expect(api.requests.list).toBe(data.requests.list);
    // The shell's own: its native confirm, Stored data, the agent panel
    expect(api.requests.remove).toBe(shell.requests.remove);
    expect(api.stored).toBe(shell.stored);
    expect(api.agentPanel).toBe(shell.agentPanel);
    expect(api.platform).toBe("darwin");
  });
});
