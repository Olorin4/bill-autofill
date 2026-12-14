import { expect, test } from "vitest";
import { runExtraction } from "../src/extract/pipeline";
import { failingExtractor, fakeExtractor, field, sampleExtraction, tinyJpeg } from "./helpers/fakes";

const upload = async () => [{ name: "page.jpg", bytes: await tinyJpeg() }];
const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-5";

test("no second call when every field passes", async () => {
  const primary = fakeExtractor(sampleExtraction(), HAIKU);
  const fallback = fakeExtractor(sampleExtraction(), OPUS);
  const r = await runExtraction(await upload(), { extract: primary.extract, fallback: fallback.extract, effort: "low" });
  expect(fallback.calls.count).toBe(0);
  expect(r.metrics.model).toBe(HAIKU);
  expect(r.metrics.steps).toHaveLength(1);
  expect(r.metrics.escalation).toBeNull();
});

test("low confidence alone does not escalate", async () => {
  const primary = fakeExtractor(sampleExtraction({ fullName: field("ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ", "low") }), HAIKU);
  const fallback = fakeExtractor(sampleExtraction(), OPUS);
  await runExtraction(await upload(), { extract: primary.extract, fallback: fallback.extract, effort: "low" });
  expect(fallback.calls.count).toBe(0);
});

test("a failed field sends the bill to the fallback, whose answer wins; costs add up", async () => {
  const primary = fakeExtractor(sampleExtraction({ postalCode: field("5513") }), HAIKU);
  const fallback = fakeExtractor(sampleExtraction(), OPUS);
  const r = await runExtraction(await upload(), { extract: primary.extract, fallback: fallback.extract, effort: "low" });
  expect(fallback.calls.count).toBe(1);
  expect(r.fields.postalCode).toBe("55134");
  expect(r.metrics.model).toBe(OPUS);
  expect(r.metrics.escalation).toEqual({ from: HAIKU, reasons: ["postalCode"] });
  expect(r.metrics.steps.map((s) => s.model)).toEqual([HAIKU, OPUS]);
  expect(r.metrics.inputTokens).toBe(20_000);
  expect(r.metrics.latencyMs).toBe(2468);
  const parts = r.metrics.steps.map((s) => s.cost.usd);
  expect(r.metrics.cost.usd).toBeCloseTo(parts[0]! + parts[1]!, 10);
  expect(r.metrics.cost.formula).toContain("$0.10"); // Haiku's input price
  expect(r.metrics.cost.formula).toContain("$4"); // Opus's input price
});

test("a failed first call sends the bill to the fallback", async () => {
  const primary = failingExtractor("unparseable");
  const fallback = fakeExtractor(sampleExtraction(), OPUS);
  const r = await runExtraction(await upload(), { extract: primary.extract, fallback: fallback.extract, effort: "low" });
  expect(r.metrics.model).toBe(OPUS);
  expect(r.metrics.escalation?.reasons).toEqual(["unparseable"]);
});

test("if the fallback fails, the first answer is kept with a warning", async () => {
  const primary = fakeExtractor(sampleExtraction({ postalCode: field("5513") }), HAIKU);
  const fallback = failingExtractor("api");
  const r = await runExtraction(await upload(), { extract: primary.extract, fallback: fallback.extract, effort: "low" });
  expect(r.fields.postalCode).toBe("5513");
  expect(r.metrics.model).toBe(HAIKU);
  expect(r.warnings.some((w) => w.includes("δεύτερο μοντέλο"))).toBe(true);
});

test("without a fallback a failed field is just shown", async () => {
  const primary = fakeExtractor(sampleExtraction({ postalCode: field("5513") }), HAIKU);
  const r = await runExtraction(await upload(), { extract: primary.extract, effort: "low" });
  expect(r.fieldMeta.postalCode.warnings).toContain("Ο ΤΚ πρέπει να έχει 5 ψηφία.");
  expect(r.metrics.escalation).toBeNull();
});
