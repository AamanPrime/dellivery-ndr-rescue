import { z } from "zod";
import type { Language, Policy, Reason } from "../shared/types.ts";

const intent = z.enum(["schedule", "address", "payment", "return", "human", "unclear"]);
const step = z.enum(["ask_day", "ask_address", "ask_payment", "ask_return", "handoff", "redirect"]);
type Step = z.infer<typeof step>;
type RoutingContext = { reason: Reason; language: Language; actions: Policy["actions"] };
export const freeModel = "openrouter/free";
type Config = { key?: string; classifier?: string; planner?: string };
export type Route = (
  text: string,
  context: RoutingContext,
) => Promise<{ step: Step; usedPlanner: boolean } | undefined>;

// Privacy boundary: match locally, then emit only fixed category labels in fixed
// order. Even unknown names, credentials, and unformatted addresses never leave.
const cues = {
  availability:
    /availability|convenient|work shift|\bwindow\b|available|suit|resum|later|office hours|shift ends|wapas aa|fursat|free time|सुविधा|समय|வசதி|நேரம்/iu,
  retry_delivery:
    /retry|deliver again|re[\s-]?deliver|another visit|drop by|make another attempt|phir se|dobara|दोबारा|மீண்டும்/iu,
  location_change: /locat(?:e|ion)|relocat|moved|new place|destination|wrong building|pata|जगह|இடம்|முகவரி/iu,
  payment_help:
    /wallet|electronic|digitally|card payment|bank transfer|transaction|no change|cash shortage|change.{0,15}(?:payment|mode)|paise|भुगतान|பணம்|கட்டணம்/iu,
  return_request:
    /send.{0,20}(?:back|seller)|reject|unwanted|unrecognized purchase|didn.t buy|never bought|mat bhej|वापसी|திரும்ப/iu,
  operator_help:
    /talk to somebody|talk to someone|speak to|real person|callback|call back|helpdesk|insan|बात|பேச/iu,
  uncertainty: /not sure|uncertain|confus|doubt|pata nahi|samajh|पता नहीं|समझ|தெரியவில்லை|புரியவில்லை/iu,
};
const shortcuts: Record<z.infer<typeof intent>, Step> = {
  schedule: "ask_day",
  address: "ask_address",
  payment: "ask_payment",
  return: "ask_return",
  human: "handoff",
  unclear: "redirect",
};
const stepAction: Partial<Record<Step, Policy["actions"][number]>> = {
  ask_day: "reattempt",
  ask_address: "address_update",
  ask_payment: "prepaid",
  ask_return: "rto",
};
const response = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

// Both tasks share one OpenRouter key, quota and cooldown.
function gateway(key: string, http: typeof fetch) {
  let inFlight = 0;
  let pausedUntil = 0;
  const starts: number[] = [];
  const request: typeof fetch = async (url, init) => {
    const res = await http(url, { ...init, redirect: "error" });
    if (res.status === 429 || res.status >= 500) {
      const retry = res.headers.get("Retry-After");
      const ms = retry ? (Number.isFinite(+retry) ? +retry * 1000 : Date.parse(retry) - Date.now()) : 0;
      pausedUntil = Date.now() + Math.max(5000, ms || 0);
    } else if (res.status === 401 || res.status === 403) {
      pausedUntil = Date.now() + 60_000;
    }
    return res;
  };
  return async <T extends string>(
    model: string,
    input: object,
    instructions: string,
    field: string,
    values: readonly T[],
    schema: z.ZodType<T>,
  ): Promise<T | undefined> => {
    const now = Date.now();
    while (starts.length && starts[0] <= now - 60_000) starts.shift();
    if (inFlight >= 4 || starts.length >= 20 || now < pausedUntil) return;
    starts.push(now);
    inFlight++;
    try {
      const system = `${instructions} Return only JSON with key "${field}" and one value from ${values.join(", ")}.`;
      const free = model === freeModel || model.endsWith(":free");
      const signal = AbortSignal.timeout(field === "step" ? 5000 : 2000);
      const res = await request("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content: system,
            },
            { role: "user", content: JSON.stringify(input) },
          ],
          temperature: 0,
          max_tokens: free ? 256 : 64,
          stream: false,
          provider: { require_parameters: !free, data_collection: "deny" },
          // Free providers vary in schema support. Validate all output locally.
          response_format: free
            ? undefined
            : {
                type: "json_schema",
                json_schema: {
                  name: `delivery_${field}`,
                  strict: true,
                  schema: {
                    type: "object",
                    properties: { [field]: { type: "string", enum: values } },
                    required: [field],
                    additionalProperties: false,
                  },
                },
              },
        }),
        signal,
      });
      if (!res.ok) {
        await res.body?.cancel();
        return;
      }
      const envelope = response.parse(await res.json());
      const content = envelope.choices[0].message.content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
      return z
        .object({ [field]: schema })
        .strict()
        .parse(JSON.parse(content))[field];
    } catch {
      // No request/response payload or provider exception is written to logs.
      return;
    } finally {
      inFlight--;
    }
  };
}

export function modelRouter({ key, classifier, planner = freeModel }: Config, http = fetch): Route | undefined {
  if (!key) return;
  const ask = gateway(key, http);
  return async (text, { reason, language, actions }) => {
    const signals = Object.entries(cues)
      .filter(([, pattern]) => pattern.test(text))
      .map(([label]) => label);
    if (!signals.length) return;
    const safe = { signals, reason, language };
    // The default model interprets the cues and chooses the reply in one request.
    const label =
      classifier && classifier !== planner
        ? await ask(
            classifier,
            safe,
            "Classify the customer's likely delivery intent from these privacy-safe indicators. Use unclear if there is insufficient evidence.",
            "intent",
            intent.options,
            intent,
          )
        : undefined;
    const allowed = step.options.filter(
      (option) => !stepAction[option] || actions.includes(stepAction[option]),
    );
    const next = await ask(
      planner,
      { ...safe, intent: label ?? "unknown", allowed },
      "Choose the next clarification for a failed delivery. ask_day asks for a new delivery day; ask_address asks for corrected details; ask_payment asks if the customer wants a prepaid link; ask_return asks whether to return; handoff escalates to a person; redirect returns to the original delivery topic. You cannot confirm a change or send a refund, promise, or payment link. If signals conflict or the customer seems unsure, prefer handoff or redirect. Choose only from allowed.",
      "step",
      allowed,
      step,
    );
    if (next && allowed.includes(next)) return { step: next, usedPlanner: true };
    if (label && allowed.includes(shortcuts[label])) return { step: shortcuts[label], usedPlanner: false };
  };
}
