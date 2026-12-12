import { beforeEach, describe, expect, it, vi } from "vitest";

const sendPushToUsers = vi.fn();
vi.mock("./push", async (orig) => ({
  ...(await orig<typeof import("./push")>()),
  sendPushToUsers: (...args: unknown[]) => sendPushToUsers(...args),
}));

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function ctxFor(id: number): TrpcContext {
  return {
    user: { id, role: "user", name: "T", email: "t@example.com", clerkId: `c${id}` } as any,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("push.sendTest", () => {
  beforeEach(() => {
    sendPushToUsers.mockReset();
    sendPushToUsers.mockResolvedValue({ sent: 1, expired: 0, errors: 0, reachedUserIds: [] });
  });

  it("sends only to the caller, with the test wording", async () => {
    await appRouter.createCaller(ctxFor(7001)).push.sendTest();
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);
    expect(sendPushToUsers).toHaveBeenCalledWith([7001], {
      title: "Notifications are on",
      body: "Your result will arrive like this.",
      url: "/game",
      tag: "munymo-test",
    });
  });

  it("returns quietly, without sending, when called again within a minute", async () => {
    const caller = appRouter.createCaller(ctxFor(7002));
    await caller.push.sendTest();
    const second = await caller.push.sendTest();
    expect(second.limited).toBe(true);
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);
  });

  it("rejects signed-out callers", async () => {
    const ctx = { ...ctxFor(1), user: null } as unknown as TrpcContext;
    await expect(appRouter.createCaller(ctx).push.sendTest()).rejects.toThrow();
  });
});
