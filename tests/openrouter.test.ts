import { afterEach, expect, test, vi } from "vitest";
import { ExtractionError } from "../src/extract/claude";
import type { PreparedBill } from "../src/extract/ingest";
import { createOpenRouterExtractor, getOpenRouterPrice } from "../scripts/lib/openrouter";
import { sampleExtraction } from "./helpers/fakes";

const bill: PreparedBill = {
  pages: [1, 2, 3].map(() => ({ mimeType: "image/jpeg" as const, data: Buffer.from("jpg"), width: 10, height: 10 })),
  warnings: [],
  preprocessMs: 1,
};

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return calls;
}

const completion = (content: string) => ({
  choices: [{ message: { content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 7000, completion_tokens: 300 },
});

test("sends a strict json_schema request with one image per page", async () => {
  const calls = stubFetch(completion(JSON.stringify(sampleExtraction())));
  await createOpenRouterExtractor({ model: "google/gemini-3.8-flash", apiKey: "k" })(bill);
  const req = JSON.parse(String(calls[0]!.init.body));
  expect(calls[0]!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
  expect(req.model).toBe("google/gemini-3.8-flash");
  expect(req.response_format.type).toBe("json_schema");
  expect(req.response_format.json_schema.strict).toBe(true);
  const user = req.messages.find((m: { role: string }) => m.role === "user");
  expect(user.content.filter((c: { type: string }) => c.type === "image_url")).toHaveLength(3);
  expect(user.content[0].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
  expect(req.messages[0].role).toBe("system");
});

test("maps tokens and parsed output", async () => {
  stubFetch(completion(JSON.stringify(sampleExtraction())));
  const call = await createOpenRouterExtractor({ model: "m", apiKey: "k" })(bill);
  expect(call).toMatchObject({ model: "m", inputTokens: 7000, outputTokens: 300 });
  expect(call.extraction.address.value).toBe("ΜΑΚΕΔΟΝΙΑΣ 41");
});

test("invalid JSON is unparseable", async () => {
  stubFetch(completion("not json"));
  const err = await createOpenRouterExtractor({ model: "m", apiKey: "k" })(bill).catch((e: unknown) => e);
  expect((err as ExtractionError).reason).toBe("unparseable");
});

test("HTTP error is an api failure", async () => {
  stubFetch({ error: { message: "nope" } }, 500);
  const err = await createOpenRouterExtractor({ model: "m", apiKey: "k" })(bill).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ExtractionError);
  expect((err as ExtractionError).reason).toBe("api");
});

test("price comes from the models list, per million tokens", async () => {
  stubFetch({ data: [{ id: "m", pricing: { prompt: "0.000000825", completion: "0.000004125" } }] });
  expect(await getOpenRouterPrice("m")).toEqual({ inputPerMTok: 0.825, outputPerMTok: 4.125 });
});
