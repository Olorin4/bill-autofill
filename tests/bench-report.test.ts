import { expect, test } from "vitest";
import { summarize, type BenchRun } from "../scripts/lib/bench-report";

const all = (v: boolean) => ({ fullName: v, address: v, postalCode: v, city: v, supplyNumber: v });
const run = (over: Partial<BenchRun>): BenchRun => ({
  model: "a",
  bill: "logariasmos_1",
  variant: "original",
  fields: null,
  correct: all(true),
  latencyMs: 1000,
  inputTokens: 1000,
  outputTokens: 100,
  usd: 0.01,
  eur: 0.009,
  error: null,
  ...over,
});

test("summarize counts originals and variants separately; an error scores 0/5", () => {
  const [s] = summarize([
    run({ latencyMs: 1000 }),
    run({ variant: "phone", correct: { ...all(true), address: false }, latencyMs: 3000 }),
    run({ variant: "blurry", correct: null, error: "api", latencyMs: null, inputTokens: 0, outputTokens: 0, usd: 0, eur: 0 }),
  ]);
  expect(s).toMatchObject({
    model: "a",
    originalsCorrect: 5,
    originalsTotal: 5,
    variantsCorrect: 4,
    variantsTotal: 10,
    errors: 1,
    medianLatencyMs: 2000,
  });
  // Means are over successful calls only
  expect(s!.meanEurPerBill).toBeCloseTo(0.009);
  expect(s!.meanInputTokens).toBe(1000);
});

test("simulateCascade uses the fallback run only when a field fails a check", async () => {
  const { simulateCascade } = await import("../scripts/lib/bench-report");
  const good = { fullName: "Α Β", address: "Χ 1", postalCode: "11362", city: "ΑΘΗΝΑ", supplyNumber: "1 00527419-03 6" };
  const runs = [
    run({ model: "h", bill: "b1", fields: good, eur: 0.001, latencyMs: 1000 }),
    run({ model: "h", bill: "b2", fields: { ...good, postalCode: "1136" }, correct: { ...all(true), postalCode: false }, eur: 0.001, latencyMs: 1000 }),
    run({ model: "o", bill: "b1", fields: good, eur: 0.04, latencyMs: 5000 }),
    run({ model: "o", bill: "b2", fields: good, eur: 0.04, latencyMs: 5000 }),
  ];
  const sim = simulateCascade(runs, "h", "o", "h → o");
  expect(sim).toHaveLength(2);
  expect(sim[0]).toMatchObject({ model: "h → o", bill: "b1", eur: 0.001, latencyMs: 1000, escalated: false });
  expect(sim[1]).toMatchObject({ model: "h → o", bill: "b2", latencyMs: 6000, escalated: true });
  expect(sim[1]!.eur).toBeCloseTo(0.041);
  expect(sim[1]!.correct!.postalCode).toBe(true);
});
