import { expect, test } from "vitest";
import { readConfig } from "../src/server/config";

test("defaults: Haiku then Opus, low effort, localhost only", () => {
  expect(readConfig({ ANTHROPIC_API_KEY: "k" })).toEqual({
    model: "claude-haiku-5-5",
    fallbackModel: "claude-opus-5-5",
    effort: "low",
    host: "127.0.0.1",
    port: 4200,
  });
});

test("empty fallback turns the second step off; HOST and PORT override", () => {
  const c = readConfig({ ANTHROPIC_API_KEY: "k", BILL_FALLBACK_MODEL: "", HOST: "0.0.0.0", PORT: "8080" });
  expect(c).toMatchObject({ fallbackModel: null, host: "0.0.0.0", port: 8080 });
});

test("a model without a price fails at startup, before any paid call", () => {
  expect(() => readConfig({ ANTHROPIC_API_KEY: "k", BILL_MODEL: "claude-haiku-5-5-20261201" })).toThrow(/price/);
  expect(() => readConfig({ ANTHROPIC_API_KEY: "k", BILL_FALLBACK_MODEL: "claude-x" })).toThrow(/price/);
});

test("an unknown effort level fails at startup", () => {
  expect(() => readConfig({ ANTHROPIC_API_KEY: "k", BILL_EFFORT: "lwo" })).toThrow(/BILL_EFFORT/);
});

test("a missing API key fails at startup", () => {
  expect(() => readConfig({})).toThrow(/ANTHROPIC_API_KEY/);
});
