import { eq } from "drizzle-orm";
import { db } from "@/db";
import { familySettings } from "@/db/schema";
import { decryptSecret } from "./crypto";

/**
 * The embedded coach. It only interprets numbers the backend already computed.
 * It never performs actions. If no provider is configured or the call fails, callers
 * fall back to deterministic text, so the product never depends on the model.
 */
export type AiConfig = { enabled: boolean; baseUrl: string; model: string; apiKey: string | null; source: "family" | "environment" | "none" };

const OPENAI = { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" };
const GROQ = { baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" };

/** A family-supplied key uses only family-configured endpoints; server keys use server-owned endpoints. */
export async function resolveAiConfig(familyId: string): Promise<AiConfig> {
  const [settings] = await db.select().from(familySettings).where(eq(familySettings.familyId, familyId)).limit(1);
  const enabled = settings?.aiEnabled ?? true;
  const make = (apiKey: string | null, baseUrl: string, model: string, source: AiConfig["source"]): AiConfig => ({
    enabled,
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    model,
    source,
  });

  const familyKey = settings?.aiApiKeyEncrypted ? decryptSecret(settings.aiApiKeyEncrypted) : null;
  if (familyKey) {
    return make(familyKey, settings?.aiBaseUrl || OPENAI.baseUrl, settings?.aiModel || OPENAI.model, "family");
  }

  const { AI_API_KEY, AI_BASE_URL, AI_MODEL, GROQ_API_KEY, GROQ_MODEL } = process.env;
  // Explicit generic-provider configuration takes precedence when both are present.
  if (AI_API_KEY) return make(AI_API_KEY, AI_BASE_URL || OPENAI.baseUrl, AI_MODEL || OPENAI.model, "environment");
  if (GROQ_API_KEY) return make(GROQ_API_KEY, GROQ.baseUrl, GROQ_MODEL || GROQ.model, "environment");
  return make(null, OPENAI.baseUrl, OPENAI.model, "none");
}

const SYSTEM = `You are the quiet financial coach inside Planned, a family money app. You explain numbers the app has already calculated. Rules:
- Be warm, plain and brief (2–4 sentences). No emojis. No exclamation marks. Never call yourself an AI or assistant.
- Only reference figures provided in the context. Never invent numbers, dates or events.
- Never instruct anyone to move money, and never claim you did. You may suggest a conversation or a small next step a parent could take in the app.
- If the audience is a child, use simpler words and encouragement without being childish.`;

function isGroqGptOss(config: AiConfig): boolean {
  if (!config.model.startsWith("openai/gpt-oss")) return false;
  try {
    return new URL(config.baseUrl).hostname === "api.groq.com";
  } catch {
    return false;
  }
}

export async function interpret(
  familyId: string,
  question: string,
  context: Record<string, unknown>,
  audience: "parent" | "child",
): Promise<{ text: string; source: "model" | "fallback" }> {
  const fallback = deterministicFallback(question, context);
  let config: AiConfig;
  try {
    config = await resolveAiConfig(familyId);
  } catch {
    // A database/configuration failure must not take down the coach experience.
    return { text: fallback, source: "fallback" };
  }
  if (!config.enabled || !config.apiKey) return { text: fallback, source: "fallback" };

  const providerOptions = isGroqGptOss(config)
    ? { max_completion_tokens: 1024, reasoning_effort: "low", include_reasoning: false }
    : { max_tokens: 220 };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.4,
        ...providerOptions,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Audience: ${audience}\nContext (JSON, authoritative): ${JSON.stringify(context)}\n\nQuestion: ${question}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) return { text: fallback, source: "fallback" };
    const json = (await response.json()) as { choices?: { message?: { content?: string | null } }[] };
    const generatedText = json.choices?.[0]?.message?.content?.trim();
    if (!generatedText) return { text: fallback, source: "fallback" };
    return { text: generatedText, source: "model" };
  } catch {
    return { text: fallback, source: "fallback" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Rule-based prose for when no provider is configured. */
function deterministicFallback(question: string, ctx: Record<string, unknown>): string {
  const n = (key: string) => (typeof ctx[key] === "number" ? (ctx[key] as number) : null);
  const currency = typeof ctx.currency === "string" ? ctx.currency : "";
  const format = (value: number) => `${currency} ${value.toLocaleString()}`.trim();
  const saved = n("savedThisMonth");
  const savedPrevious = n("savedLastMonth");
  const spent = n("spentThisMonth");
  const spentPrevious = n("spentLastMonth");
  const total = n("totalSavings");
  const goals = n("activeGoals");
  const sentences: string[] = [];

  if (saved !== null) {
    if (saved === 0) {
      sentences.push("Nothing has been saved yet this month, which usually just means the month is young or an allowance hasn't landed.");
    } else if (savedPrevious !== null && savedPrevious > 0) {
      const difference = Math.round(((saved - savedPrevious) / savedPrevious) * 100);
      sentences.push(
        difference >= 0
          ? `The family has put away ${format(saved)} so far this month, ${difference}% more than at this point last month.`
          : `The family has put away ${format(saved)} this month, ${Math.abs(difference)}% less than at this point last month.`,
      );
    } else {
      sentences.push(`The family has put away ${format(saved)} so far this month.`);
    }
  }

  if (spent !== null && spent > 0) {
    if (spentPrevious !== null && spentPrevious > 0 && spent > spentPrevious * 1.25) {
      sentences.push(`Spending is noticeably up at ${format(spent)}, compared with ${format(spentPrevious)} last month.`);
    } else {
      sentences.push(`Spending sits at ${format(spent)}, which looks in proportion.`);
    }
  }

  if (total !== null && total > 0) {
    sentences.push(`Altogether there is ${format(total)} in savings and goals${goals ? `, across ${goals} active ${goals === 1 ? "goal" : "goals"}` : ""}.`);
  }
  if (typeof ctx.childrenSavingThisMonth === "string") {
    sentences.push(`${ctx.childrenSavingThisMonth} children have saved something this month.`);
  }

  sentences.push(
    /talk|conversation|discuss/i.test(question)
      ? "A good conversation starter: ask each child what they chose not to buy this month, and how that felt."
      : "Small, regular amounts matter more than big one-offs — that is what these numbers reward.",
  );
  return sentences.join(" ");
}
