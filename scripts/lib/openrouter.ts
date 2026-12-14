/**
 * Non-Claude models for the benchmark only, through OpenRouter's
 * OpenAI-compatible API. Same prompt, same page images, same output schema as
 * the app, so the comparison is like for like.
 */
import { z } from "zod";
import { ExtractionError, type Extractor } from "../../src/extract/claude";
import type { Price } from "../../src/extract/pricing";
import { SYSTEM_PROMPT, USER_INSTRUCTION } from "../../src/extract/prompt";
import { ExtractionSchema } from "../../src/extract/schema";

const BASE = "https://openrouter.ai/api/v1";

function jsonSchema() {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(ExtractionSchema) as Record<string, unknown>;
  return schema;
}

export function createOpenRouterExtractor(opts: { model: string; apiKey: string; timeoutMs?: number }): Extractor {
  return async (bill) => {
    const body = {
      model: opts.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            ...bill.pages.map((p) => ({
              type: "image_url",
              image_url: { url: `data:${p.mimeType};base64,${p.data.toString("base64")}` },
            })),
            { type: "text", text: USER_INSTRUCTION },
          ],
        },
      ],
      response_format: { type: "json_schema", json_schema: { name: "bill", strict: true, schema: jsonSchema() } },
    };

    const started = performance.now();
    let json: any;
    try {
      const res = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      });
      json = await res.json();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${json?.error?.message ?? "unknown error"}`);
    } catch (e) {
      throw new ExtractionError("api", e instanceof Error ? e.message : String(e));
    }
    const latencyMs = Math.round(performance.now() - started);

    const choice = json.choices?.[0];
    if (choice?.finish_reason === "length") throw new ExtractionError("max_tokens", "Output was cut off.");
    let extraction;
    try {
      extraction = ExtractionSchema.parse(JSON.parse(choice?.message?.content ?? ""));
    } catch {
      throw new ExtractionError("unparseable", "The model's answer did not match the schema.");
    }

    return {
      extraction,
      model: opts.model,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      latencyMs,
    };
  };
}

/** OpenRouter lists prices in USD per token; convert to USD per million tokens. */
export async function getOpenRouterPrice(model: string): Promise<Price> {
  const res = await fetch(`${BASE}/models`);
  const { data } = (await res.json()) as { data: { id: string; pricing: { prompt: string; completion: string } }[] };
  const m = data.find((x) => x.id === model);
  if (!m) throw new Error(`OpenRouter has no model "${model}"`);
  const perMTok = (perToken: string) => Math.round(Number(perToken) * 1e6 * 1e6) / 1e6;
  return { inputPerMTok: perMTok(m.pricing.prompt), outputPerMTok: perMTok(m.pricing.completion) };
}
