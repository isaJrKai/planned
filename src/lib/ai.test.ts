import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLimit } = vi.hoisted(() => ({ mockLimit: vi.fn() }));

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: mockLimit }),
      }),
    }),
  },
}));
vi.mock("@/db/schema", () => ({ familySettings: { familyId: "family_id" } }));
vi.mock("drizzle-orm", () => ({ eq: vi.fn(() => "family-condition") }));
vi.mock("./crypto", () => ({
  decryptSecret: (value: string) => (value === "encrypted-family-key" ? "family-api-key" : null),
}));

import { interpret, resolveAiConfig } from "./ai";

describe("Planned AI coach provider configuration", () => {
  beforeEach(() => {
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("GROQ_MODEL", "");
    mockLimit.mockReset().mockResolvedValue([undefined]);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("selects Groq with the GPT-OSS 120B defaults when only GROQ_API_KEY is configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-secret");

    await expect(resolveAiConfig("family-1")).resolves.toEqual({
      enabled: true,
      apiKey: "groq-secret",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "openai/gpt-oss-120b",
      source: "environment",
    });
  });

  it("allows an explicit Groq model override", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-secret");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");

    const config = await resolveAiConfig("family-1");

    expect(config.model).toBe("openai/gpt-oss-20b");
    expect(config.baseUrl).toBe("https://api.groq.com/openai/v1");
  });

  it("keeps explicit generic provider settings ahead of Groq environment settings", async () => {
    vi.stubEnv("AI_API_KEY", "generic-secret");
    vi.stubEnv("AI_BASE_URL", "https://ai.example/v1/");
    vi.stubEnv("AI_MODEL", "custom-model");
    vi.stubEnv("GROQ_API_KEY", "groq-secret");

    const config = await resolveAiConfig("family-1");

    expect(config).toMatchObject({
      apiKey: "generic-secret",
      baseUrl: "https://ai.example/v1",
      model: "custom-model",
      source: "environment",
    });
  });

  it("keeps a family's encrypted provider configuration ahead of server environment keys", async () => {
    mockLimit.mockResolvedValue([{
      aiEnabled: true,
      aiApiKeyEncrypted: "encrypted-family-key",
      aiBaseUrl: "https://family-provider.example/v1/",
      aiModel: "family-model",
    }]);
    vi.stubEnv("GROQ_API_KEY", "groq-secret");

    const config = await resolveAiConfig("family-1");

    expect(config).toMatchObject({
      apiKey: "family-api-key",
      baseUrl: "https://family-provider.example/v1",
      model: "family-model",
      source: "family",
    });
  });
});

describe("Planned AI coach interpretation", () => {
  beforeEach(() => {
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("GROQ_MODEL", "");
    mockLimit.mockReset().mockResolvedValue([undefined]);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends Groq GPT-OSS-compatible token and reasoning options", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-secret");
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ choices: [{ message: { content: "A steady month so far." } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));

    const result = await interpret("family-1", "How are we doing?", { savedThisMonth: 100 }, "parent");

    expect(result).toEqual({ text: "A steady month so far.", source: "model" });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer groq-secret");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "openai/gpt-oss-120b",
      max_completion_tokens: 1024,
      reasoning_effort: "low",
      include_reasoning: false,
    });
    expect(body.max_tokens).toBeUndefined();
  });

  it("uses deterministic insights when the provider is disabled", async () => {
    mockLimit.mockResolvedValue([{ aiEnabled: false }]);
    vi.stubEnv("GROQ_API_KEY", "groq-secret");

    const result = await interpret("family-1", "How are we doing?", { savedThisMonth: 250 }, "parent");

    expect(result.source).toBe("fallback");
    expect(result.text).toContain("250");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses deterministic insights when the provider returns an error", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-secret");
    vi.mocked(fetch).mockResolvedValue(new Response("provider unavailable", { status: 503 }));

    const result = await interpret("family-1", "How are we doing?", { savedThisMonth: 250 }, "parent");

    expect(result.source).toBe("fallback");
    expect(result.text).toContain("250");
  });

  it("uses deterministic insights when database configuration cannot be read", async () => {
    mockLimit.mockRejectedValue(new Error("database unavailable"));

    const result = await interpret("family-1", "How are we doing?", { savedThisMonth: 250 }, "parent");

    expect(result.source).toBe("fallback");
    expect(result.text).toContain("250");
    expect(fetch).not.toHaveBeenCalled();
  });
});
