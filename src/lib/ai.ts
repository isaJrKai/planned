import { eq } from "drizzle-orm";
import { db } from "@/db";
import { familySettings } from "@/db/schema";
import { decryptSecret } from "./crypto";

/**
 * The embedded coach. It only ever interprets numbers the backend already computed.
 * It never performs actions. If no provider is configured or the call fails, callers
 * fall back to deterministic text, so the product never depends on the model.
 */
export type AiConfig = { enabled: boolean; baseUrl: string; model: string; apiKey: string | null; source: "family" | "environment" | "none" };

const OPENAI = { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" };
const GROQ = { baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" };

/** A family-supplied key uses only family-configured endpoints; server keys always use server-owned endpoints. */
export async function resolveAiConfig(familyId: string): Promise<AiConfig> {
  const [s] = await db.select().from(familySettings).where(eq(familySettings.familyId, familyId)).limit(1);
  const enabled = s?.aiEnabled ?? true;
  const make = (apiKey: string | null, baseUrl: string, model: string, source: AiConfig["source"]): AiConfig => ({
    enabled,
    apiKey,
    baseUrl: baseUrl.replace(/\/$/, ""),
    model,
    source,
  });

  const famKey = s?.aiApiKeyEncrypted ? decryptSecret(s.aiApiKeyEncrypted) : null;
  if (famKey) return make(famKey, s?.aiBaseUrl || OPENAI.baseUrl, s?.aiModel || OPENAI.model, "family");

  const { AI_API_KEY, AI_BASE_URL, AI_MODEL, GROQ_API_KEY, GROQ_MODEL } = process.env;
  if (AI_API_KEY) return make(AI_API_KEY, AI_BASE_URL || OPENAI.baseUrl, AI_MODEL || OPENAI.model, "environment");
  if (GROQ_API_KEY) return make(GROQ_API_KEY, GROQ.baseUrl, GROQ_MODEL || GROQ.model, "environment");
  return make(null, OPENAI.baseUrl, OPENAI.model, "none");
}

const SYSTEM = `You are the quiet financial coach inside Planned, a family money app. You explain numbers the app has already calculated. Rules:
- Be warm, plain and brief (2–4 sentences). No emojis. No exclamation marks. Never call yourself an AI or assistant.
- Only reference figures provided in the context. Never invent numbers, dates or events.
- Never instruct anyone to move money, and never claim you did. You may suggest a conversation or a small next step a parent could take in the app.
- If the audience is a child, use simpler words and encouragement without being childish.`;

export async function interpret(familyId: string, question: string, context: Record<string, unknown>, audience: "parent" | "child"): Promise<{ text: string; source: "model" | "fallback" }> {
  const cfg = await resolveAiConfig(familyId);
  const fallback = deterministicFallback(question, context);
  if (!cfg.enabled || !cfg.apiKey) return { text: fallback, source: "fallback" };

  const isGroqReasoning = cfg.baseUrl.startsWith("https://api.groq.com/") && cfg.model.startsWith("openai/gpt-oss");
  const tokenOptions = isGroqReasoning
    ? { max_completion_tokens: 1024, reasoning_effort: "low", include_reasoning: false }
    : { max_tokens: 220 };
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.4,
        ...tokenOptions,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Audience: ${audience}\nContext (JSON, authoritative): ${JSON.stringify(context)}\n\nQuestion: ${question}` },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { text: fallback, source: "fallback" };
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) return { text: fallback, source: "fallback" };
    return { text, source: "model" };
  } catch {
    return { text: fallback, source: "fallback" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Rule-based prose for when no provider is configured. */
function deterministicFallback(question: string, ctx: Record<string, unknown>): string {
  const n = (k: string) => (typeof ctx[k] === "number" ? (ctx[k] as number) : null);
  const cur = typeof ctx.currency === "string" ? (ctx.currency as string) : "";
  const fmt = (v: number) => `${cur} ${v.toLocaleString()}`.trim();
  const saved = n("savedThisMonth"), savedPrev = n("savedLastMonth"), spent = n("spentThisMonth"), spentPrev = n("spentLastMonth"), total = n("totalSavings"), goals = n("activeGoals");
  const s: string[] = [];
  if (saved !== null) {
    if (saved === 0) s.push("Nothing has been saved yet this month, which usually just means the month is young or an allowance hasn't landed.");
    else if (savedPrev && savedPrev > 0) {
      const d = Math.round(((saved - savedPrev) / savedPrev) * 100);
      s.push(d >= 0 ? `The family has put away ${fmt(saved)} so far this month, ${d}% more than at this point last month.` : `The family has put away ${fmt(saved)} this month, ${Math.abs(d)}% less than at this point last month.`);
    } else s.push(`The family has put away ${fmt(saved)} so far this month.`);
  }
  if (spent !== null && spent > 0) {
    if (spentPrev && spent > spentPrev * 1.25) s.push(`Spending is noticeably up at ${fmt(spent)}, compared with ${fmt(spentPrev)} last month.`);
    else s.push(`Spending sits at ${fmt(spent)}, which looks in proportion.`);
  }
  if (total !== null && total > 0) s.push(`Altogether there is ${fmt(total)} in savings and goals${goals ? `, across ${goals} active ${goals === 1 ? "goal" : "goals"}` : ""}.`);
  if (typeof ctx.childrenSavingThisMonth === "string") s.push(`${ctx.childrenSavingThisMonth} children have saved something this month.`);
  const closing = /talk|conversation|discuss/i.test(question)
    ? "A good conversation starter: ask each child what they chose not to buy this month, and how that felt."
    : "Small, regular amounts matter more than big one-offs — that is what these numbers reward.";
  s.push(closing);
  return s.join(" ");
}
