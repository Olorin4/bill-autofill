/**
 * The deliverable for the 3 sample bills: what the app extracts from each, with
 * response time, tokens and cost (calculation written out).
 *
 *   npm run samples   → results/samples.json
 *
 * Uses the same pipeline as the web app, with BILL_MODEL / BILL_EFFORT from .env.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClaudeExtractor } from "../src/extract/claude";
import { runExtraction } from "../src/extract/pipeline";
import { FX_SOURCE, PRICE_SOURCE } from "../src/extract/pricing";
import { readConfig } from "../src/server/config";
import type { ExtractResponse } from "../src/extract/types";

interface SampleResult {
  file: string;
  supplier: string | null;
  pages: number;
  answeredBy: string;
  escalation: ExtractResponse["metrics"]["escalation"];
  fields: ExtractResponse["fields"];
  fieldMeta: ExtractResponse["fieldMeta"];
  warnings: string[];
  metrics: {
    latencyMs: number;
    preprocessMs: number;
    inputTokens: number;
    outputTokens: number;
    cost: { usd: number; eur: number; formula: string };
    steps: { model: string; latencyMs: number; inputTokens: number; outputTokens: number; eur: number }[];
  };
}

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

// Same settings and checks as the server: fails before any paid call on a typo.
const { model, fallbackModel, effort } = readConfig(process.env);
const extract = createClaudeExtractor({ model, effort });
const fallback = fallbackModel ? createClaudeExtractor({ model: fallbackModel, effort }) : undefined;

const bills: SampleResult[] = [];
for (const file of readdirSync("samples").filter((f) => f.endsWith(".pdf")).sort()) {
  const r = await runExtraction([{ name: file, bytes: readFileSync(join("samples", file)) }], { extract, fallback, effort });
  const { model: answeredBy, effort: _e, cost, steps, escalation, ...timing } = r.metrics;
  bills.push({
    file,
    supplier: r.supplier,
    pages: r.pageCount,
    fields: r.fields,
    fieldMeta: r.fieldMeta,
    warnings: r.warnings,
    answeredBy,
    escalation,
    metrics: { ...timing, cost: { usd: cost.usd, eur: cost.eur, formula: cost.formula }, steps: steps.map((s) => ({ model: s.model, latencyMs: s.latencyMs, inputTokens: s.inputTokens, outputTokens: s.outputTokens, eur: s.cost.eur })) },
  });
  console.log(`${file}: ${(r.metrics.latencyMs / 1000).toFixed(1)} s, ${r.metrics.inputTokens} in / ${r.metrics.outputTokens} out, €${cost.eur.toFixed(4)}`);
}

const sum = (pick: (b: SampleResult) => number) => bills.reduce((n, b) => n + pick(b), 0);
const out = {
  generatedAt: new Date().toISOString(),
  model,
  fallbackModel,
  effort,
  priceSource: PRICE_SOURCE,
  fxSource: FX_SOURCE,
  notes: [
    "A bill goes to fallbackModel only when a field fails a check (see docs/design.md); answeredBy says which model filled the form.",
    "latencyMs is the model API call(s) only; preprocessMs (PDF rendering and resizing) is reported separately.",
    "outputTokens include thinking tokens, which are billed as output.",
    "All personal data in the sample bills is fictional.",
  ],
  bills,
  totals: {
    latencyMs: sum((b) => b.metrics.latencyMs),
    inputTokens: sum((b) => b.metrics.inputTokens),
    outputTokens: sum((b) => b.metrics.outputTokens),
    usd: sum((b) => b.metrics.cost.usd),
    eur: sum((b) => b.metrics.cost.eur),
  },
};
mkdirSync("results", { recursive: true });
writeFileSync("results/samples.json", JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote results/samples.json (total €${out.totals.eur.toFixed(4)})`);
