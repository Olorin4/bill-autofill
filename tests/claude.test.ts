import type Anthropic from "@anthropic-ai/sdk";
import { expect, test } from "vitest";
import { createClaudeExtractor, ExtractionError } from "../src/extract/claude";
import type { PreparedBill } from "../src/extract/ingest";
import type { ModelExtraction } from "../src/extract/schema";

const field = (value: string | null) => ({ value, sourceLabel: "Διεύθυνση Παροχής", confidence: "high" as const });
const extraction: ModelExtraction = {
  fullName: field("ΚΑΡΑΓΙΑΝΝΗ ΜΑΡΙΑ"),
  address: field("ΣΜΥΡΝΗΣ 22"),
  postalCode: field("13561"),
  city: field("ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ"),
  supplyNumber: field("1-07214837-09"),
  supplier: "NRG",
  fathersName: null,
  mailingAddress: "ΣΜΥΡΝΗΣ 14, 13561 ΑΓ.ΑΝΑΡΓΥΡΟΙ",
  arrearsNotice: false,
  notes: [],
};

const bill: PreparedBill = {
  pages: [1, 2].map(() => ({ mimeType: "image/jpeg" as const, data: Buffer.from("jpg"), width: 10, height: 10 })),
  warnings: [],
  preprocessMs: 5,
};

/** A stand-in for the SDK client that records the request and returns a canned reply. */
function fakeClient(reply: Record<string, unknown>) {
  const calls: Record<string, any>[] = [];
  const client = {
    messages: {
      parse: async (params: Record<string, any>) => {
        calls.push(params);
        return reply;
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const ok = { stop_reason: "end_turn", usage: { input_tokens: 9812, output_tokens: 412 }, parsed_output: extraction };

test("maps usage and parsed output", async () => {
  const { client } = fakeClient(ok);
  const call = await createClaudeExtractor({ model: "claude-opus-5-5", effort: "low", client })(bill);
  expect(call).toMatchObject({ model: "claude-opus-5-5", inputTokens: 9812, outputTokens: 412, extraction });
  expect(call.latencyMs).toBeGreaterThanOrEqual(0);
});

test("sends one image block per page, then the instruction", async () => {
  const { client, calls } = fakeClient(ok);
  await createClaudeExtractor({ model: "claude-opus-5-5", effort: "low", client })(bill);
  const req = calls[0]!;
  const content = req.messages[0].content;
  expect(content).toHaveLength(bill.pages.length + 1);
  expect(content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
  expect(content.at(-1).type).toBe("text");
  expect(req.output_config.effort).toBe("low");
  expect(req.output_config.format).toBeDefined();
  expect(req).not.toHaveProperty("thinking");
  expect(req.max_tokens).toBe(16000);
});

test.each([
  ["refusal", { ...ok, stop_reason: "refusal" }],
  ["max_tokens", { ...ok, stop_reason: "max_tokens" }],
  ["unparseable", { ...ok, parsed_output: null }],
] as const)("throws %s", async (reason, reply) => {
  const { client } = fakeClient(reply);
  const err = await createClaudeExtractor({ model: "m", effort: "low", client })(bill).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ExtractionError);
  expect((err as ExtractionError).reason).toBe(reason);
});

test("wraps API errors", async () => {
  const client = {
    messages: {
      parse: async () => {
        throw new Error("network down");
      },
    },
  } as unknown as Anthropic;
  const err = await createClaudeExtractor({ model: "m", effort: "low", client })(bill).catch((e: unknown) => e);
  expect((err as ExtractionError).reason).toBe("api");
});
