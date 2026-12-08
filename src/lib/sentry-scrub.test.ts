import { describe, expect, it } from "vitest";
import { scrubSentryEvent } from "@/lib/sentry-scrub";

describe("scrubSentryEvent", () => {
  it("removes identity, credentials, query strings and request payloads", () => {
    const event = {
      user: { id: "user-123", email: "parent@example.com", ip_address: "203.0.113.1" },
      tags: { familyId: "family-123" },
      extra: { childName: "Alex", password: "super-secret" },
      request: {
        method: "POST",
        url: "https://planned-family.vercel.app/api/transactions?child=abc&token=secret",
        headers: { cookie: "session-secret", authorization: "Bearer secret" },
        data: { description: "Child bought medicine" },
        cookies: { planned_session: "session-secret" },
      },
      breadcrumbs: [{ category: "fetch", message: "POST /api/transactions", data: { amount: 123 } }],
      contexts: { family: { name: "Smith family" }, runtime: { name: "node" } },
      message: "Contact parent@example.com at +256 700 123 456",
      exception: { values: [{ type: "Error", value: "child parent@example.com failed", stacktrace: { frames: [] } }] },
    };

    const clean = scrubSentryEvent(event);
    expect(clean.user).toBeUndefined();
    expect(clean.tags).toBeUndefined();
    expect(clean.extra).toBeUndefined();
    expect(clean.request.url).toBe("https://planned-family.vercel.app/api/transactions");
    expect(clean.request.headers).toBeUndefined();
    expect(clean.request.data).toBeUndefined();
    expect(clean.request.cookies).toBeUndefined();
    expect(clean.message).not.toContain("parent@example.com");
    expect(clean.message).not.toContain("700 123 456");
    expect(clean.breadcrumbs[0].message).toBeUndefined();
    expect(clean.breadcrumbs[0].data).toBeUndefined();
    expect(clean.contexts.family).toBeUndefined();
    expect(clean.contexts.runtime.name).toBe("node");
    expect(clean.exception.values[0].value).not.toContain("parent@example.com");
  });

  it("masks UUID and numeric identifiers in request paths", () => {
    const clean = scrubSentryEvent({
      request: { url: "https://planned-family.vercel.app/api/members/2d6f1ce8-89a1-47e1-a666-04519348c4c6" },
    });
    expect(clean.request.url).toContain("/api/members/[id]");
  });
});
