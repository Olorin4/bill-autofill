import { expect, test } from "vitest";
import { runExtraction } from "../src/extract/pipeline";
import { fakeExtractor, field, sampleExtraction, tinyJpeg } from "./helpers/fakes";

const upload = async () => [{ name: "page.jpg", bytes: await tinyJpeg() }];

test("uses model fields and formats supply number", async () => {
  const r = await runExtraction(await upload(), { extract: fakeExtractor().extract, effort: "low" });
  expect(r.fields).toEqual({
    fullName: "ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ",
    address: "ΜΑΚΕΔΟΝΙΑΣ 41",
    postalCode: "55134",
    city: "ΘΕΣΣΑΛΟΝΙΚΗ",
    supplyNumber: "2 21849307-02 5",
  });
  expect(r.fieldMeta.address).toEqual({ confidence: "high", sourceLabel: "Διεύθυνση Παροχής", warnings: [] });
  expect(r.supplier).toBe("Protergia");
  expect(r.pageCount).toBe(1);
});

test("null field becomes empty with confidence missing and a required warning", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ city: field(null) }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.fields.city).toBe("");
  expect(r.fieldMeta.city.confidence).toBe("missing");
  expect(r.fieldMeta.city.warnings).toContain("Υποχρεωτικό πεδίο.");
});

test("low confidence is passed through", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ supplyNumber: field("221849307-02 5", "low") }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.fieldMeta.supplyNumber.confidence).toBe("low");
});

test("arrears notice and model notes become general warnings", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ arrearsNotice: true, notes: ["Η διεύθυνση αλληλογραφίας διαφέρει."] }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toContain("Η διεύθυνση αλληλογραφίας διαφέρει.");
  expect(r.warnings.some((w) => w.includes("ανεξόφλητο"))).toBe(true);
});

test("metrics include tokens, timing and the cost formula", async () => {
  const r = await runExtraction(await upload(), { extract: fakeExtractor().extract, effort: "low" });
  expect(r.metrics).toMatchObject({ model: "claude-opus-5-5", effort: "low", latencyMs: 1234, inputTokens: 10_000, outputTokens: 500 });
  expect(r.metrics.preprocessMs).toBeGreaterThanOrEqual(0);
  expect(r.metrics.cost.usd).toBeCloseTo(0.05);
  expect(r.metrics.cost.formula).toContain("10,000 × $4");
});
