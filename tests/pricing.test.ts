import { expect, test } from "vitest";
import { computeCost, USD_PER_EUR } from "../src/extract/pricing";

test("computes opus cost with written formula", () => {
  const c = computeCost("claude-opus-5-5", 10_000, 500, undefined);
  expect(c.usd).toBeCloseTo((10_000 * 4 + 500 * 20) / 1e6, 10); // 0.05
  expect(c.eur).toBeCloseTo(c.usd / USD_PER_EUR, 10);
  expect(c.formula).toContain("10,000 × $4");
  expect(c.formula).toContain("500 × $20");
  expect(c.formula).toContain("€");
});

test("explicit price overrides table", () => {
  expect(
    computeCost("google/x", 1_000_000, 0, { inputPerMTok: 0.3, outputPerMTok: 2.5 }).usd,
  ).toBeCloseTo(0.3);
});

test("unknown model without price throws", () => {
  expect(() => computeCost("nope", 1, 1)).toThrow();
});
