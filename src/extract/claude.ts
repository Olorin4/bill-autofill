import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { PreparedBill } from "./ingest";
import { SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt";
import { ExtractionSchema, type ModelExtraction } from "./schema";

export interface ModelCall {
  extraction: ModelExtraction;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/** Reads one prepared bill. The app and the benchmark plug in different ones. */
export type Extractor = (bill: PreparedBill) => Promise<ModelCall>;

export type ExtractionFailure = "refusal" | "max_tokens" | "unparseable" | "api";

export class ExtractionError extends Error {
  constructor(
    readonly reason: ExtractionFailure,
    message: string,
  ) {
    super(message);
  }
}

export type Effort = "low" | "medium" | "high";

export function createClaudeExtractor(opts: { model: string; effort: Effort; client?: Anthropic }): Extractor {
  const client = opts.client ?? new Anthropic({ timeout: 60_000, maxRetries: 1 });

  return async (bill) => {
    const images = bill.pages.map((p) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: p.mimeType, data: p.data.toString("base64") },
    }));

    const started = performance.now();
    let response;
    try {
      response = await client.messages.parse({
        model: opts.model,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: [...images, { type: "text", text: USER_INSTRUCTION }] }],
        output_config: { effort: opts.effort, format: zodOutputFormat(ExtractionSchema) },
      });
    } catch (e) {
      throw new ExtractionError("api", e instanceof Error ? e.message : String(e));
    }
    const latencyMs = Math.round(performance.now() - started);

    if (response.stop_reason === "refusal") throw new ExtractionError("refusal", "The model declined to read the bill.");
    if (response.stop_reason === "max_tokens") throw new ExtractionError("max_tokens", "The model ran out of output tokens.");
    if (!response.parsed_output) throw new ExtractionError("unparseable", "The model's answer did not match the schema.");

    return {
      extraction: response.parsed_output,
      model: opts.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      latencyMs,
    };
  };
}
