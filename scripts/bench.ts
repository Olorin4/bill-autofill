/**
 * Same bills, same prompt, several models: accuracy against the hand-written
 * expected answers, latency, tokens and cost.
 *
 *   npm run bench                      → prints the cost estimate only
 *   npm run bench -- --yes             → runs everything
 *   npm run bench -- --yes --models claude-haiku-5-5,openai/gpt-6-luna
 *   npm run bench -- --yes --originals-only
 *   npm run bench -- --report-only    → rebuild bench.md from bench.json, no API calls
 *
 * Runs are sequential so latency is not distorted by parallel load.
 * Writes results/bench.json and results/bench.md.
 */
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createClaudeExtractor, type Extractor } from "../src/extract/claude";
import { prepareBill, type UploadedFile } from "../src/extract/ingest";
import { computeCost, FX_SOURCE, PRICE_SOURCE, type Price } from "../src/extract/pricing";
import { SYSTEM_PROMPT, USER_INSTRUCTION } from "../src/extract/prompt";
import { FIELD_NAMES, type FieldName } from "../src/extract/types";
import { validateFields } from "../src/extract/validate";
import { BENCH_EFFORT, BENCH_MODELS, CASCADE, ESTIMATED_OUTPUT_TOKENS } from "./bench.config";
import { renderMarkdown, simulateCascade, type BenchRun } from "./lib/bench-report";
import { createOpenRouterExtractor, getOpenRouterPrice } from "./lib/openrouter";
import { scoreBill, type Expected } from "./lib/score";

try {
  process.loadEnvFile();
} catch {
  // no .env file
}

const args = process.argv.slice(2);
const confirmed = args.includes("--yes");
const originalsOnly = args.includes("--originals-only");
const reportOnly = args.includes("--report-only");
const modelArg = args[args.indexOf("--models") + 1];
const models = args.includes("--models") && modelArg
  ? BENCH_MODELS.filter((m) => modelArg.split(",").includes(m.id))
  : BENCH_MODELS;

interface Input {
  bill: string;
  variant: string;
  files: UploadedFile[];
}

function loadInputs(): Input[] {
  const inputs: Input[] = [];
  for (const pdf of readdirSync("samples").filter((f) => f.endsWith(".pdf")).sort()) {
    const bill = basename(pdf, ".pdf");
    inputs.push({ bill, variant: "original", files: [{ name: pdf, bytes: readFileSync(join("samples", pdf)) }] });
    const dir = join("samples", "variants", bill);
    if (originalsOnly || !existsSync(dir)) continue;
    for (const variant of readdirSync(dir).sort()) {
      const pages = readdirSync(join(dir, variant)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
      inputs.push({ bill, variant, files: pages.map((p) => ({ name: p, bytes: readFileSync(join(dir, variant, p)) })) });
    }
  }
  return inputs;
}

async function priceFor(m: (typeof BENCH_MODELS)[number]): Promise<{ price?: Price; source: string }> {
  if (m.provider === "anthropic") return { source: PRICE_SOURCE };
  return { price: await getOpenRouterPrice(m.id), source: `OpenRouter models API (read ${new Date().toISOString().slice(0, 10)})` };
}

function extractorFor(m: (typeof BENCH_MODELS)[number]): Extractor {
  if (m.provider === "anthropic") return createClaudeExtractor({ model: m.id, effort: BENCH_EFFORT });
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
  return createOpenRouterExtractor({ model: m.id, apiKey });
}

function writeReport(runs: BenchRun[], expected: Record<string, Expected>, runAt: string, inputCount: number) {
  const label = `${CASCADE.primary} → ${CASCADE.fallback}`;
  const cascade = simulateCascade(runs, CASCADE.primary, CASCADE.fallback, label);
  const escalated = cascade.filter((r) => r.escalated).length;
  const header = [
    "# Model benchmark",
    "",
    `Run ${runAt.slice(0, 10)}. ${inputCount} inputs per model: the 3 sample bills and their generated photo variants (phone, blurry, lowres, exif).`,
    `Claude effort: ${BENCH_EFFORT}. Prices: Claude from ${PRICE_SOURCE}; others from the OpenRouter models API. € at ${FX_SOURCE}.`,
    "Scoring rules: docs/design.md. An error counts as 0 of 5 fields; means and latency are over successful calls.",
    "",
    `The last row is the app's two-step setup, computed from the runs above with no extra calls: ${CASCADE.primary} reads every bill, ` +
      `and the bill goes to ${CASCADE.fallback} only when a field fails a check. It escalated ${escalated} of ${cascade.length} bills.`,
  ];
  writeFileSync("results/bench.md", renderMarkdown([...runs, ...cascade], expected, header));
  console.log(`Wrote results/bench.md (two-step setup escalated ${escalated}/${cascade.length})`);
}

async function main() {
  const expected = JSON.parse(readFileSync("tests/fixtures/expected.json", "utf8")) as Record<string, Expected>;
  if (reportOnly) {
    const saved = JSON.parse(readFileSync("results/bench.json", "utf8")) as { runAt: string; runs: BenchRun[] };
    const perModel = saved.runs.filter((r) => r.model === saved.runs[0]!.model).length;
    writeReport(saved.runs, expected, saved.runAt, perModel);
    return;
  }
  const inputs = loadInputs();
  const prices = new Map<string, { price?: Price; source: string }>();
  for (const m of models) prices.set(m.id, await priceFor(m));

  // Estimate from one real token count of the first bill (images dominate the input).
  const first = await prepareBill(inputs[0]!.files);
  const counted = await new Anthropic().messages.countTokens({
    model: "claude-opus-5-5",
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          ...first.pages.map((p) => ({ type: "image" as const, source: { type: "base64" as const, media_type: p.mimeType, data: p.data.toString("base64") } })),
          { type: "text" as const, text: USER_INSTRUCTION },
        ],
      },
    ],
  });
  console.log(`${inputs.length} inputs × ${models.length} models. ~${counted.input_tokens} input tokens per bill (Claude count).`);
  let total = 0;
  for (const m of models) {
    const p = prices.get(m.id)!;
    const est = computeCost(m.id, counted.input_tokens * inputs.length, ESTIMATED_OUTPUT_TOKENS * inputs.length, p.price).usd;
    total += est;
    console.log(`  ${m.id.padEnd(28)} ~$${est.toFixed(2)}`);
  }
  console.log(`  total ~$${total.toFixed(2)}`);
  if (!confirmed) {
    console.log("Estimate only. Rerun with --yes to spend it.");
    return;
  }

  const runs: BenchRun[] = [];
  mkdirSync("results", { recursive: true });
  for (const m of models) {
    const extract = extractorFor(m);
    const p = prices.get(m.id)!;
    for (const input of inputs) {
      const base = { model: m.id, bill: input.bill, variant: input.variant };
      try {
        const bill = await prepareBill(input.files);
        const call = await extract(bill);
        const raw = Object.fromEntries(FIELD_NAMES.map((f) => [f, call.extraction[f].value])) as Record<FieldName, string | null>;
        const { fields } = validateFields(raw);
        const cost = computeCost(m.id, call.inputTokens, call.outputTokens, p.price, p.source);
        const correct = scoreBill(fields, expected[input.bill]!);
        runs.push({ ...base, fields, correct, latencyMs: call.latencyMs, inputTokens: call.inputTokens, outputTokens: call.outputTokens, usd: cost.usd, eur: cost.eur, error: null });
        const score = FIELD_NAMES.filter((f) => correct[f]).length;
        console.log(`${m.id.padEnd(28)} ${input.bill} ${input.variant.padEnd(8)} ${score}/5  ${(call.latencyMs / 1000).toFixed(1)}s  €${cost.eur.toFixed(4)}`);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        runs.push({ ...base, fields: null, correct: null, latencyMs: null, inputTokens: 0, outputTokens: 0, usd: 0, eur: 0, error });
        console.log(`${m.id.padEnd(28)} ${input.bill} ${input.variant.padEnd(8)} ERROR ${error.slice(0, 100)}`);
      }
      // Save as we go, so an interrupted run keeps what it paid for.
      writeFileSync("results/bench.json", JSON.stringify({ runAt: new Date().toISOString(), effort: BENCH_EFFORT, fxSource: FX_SOURCE, prices: Object.fromEntries(prices), runs }, null, 2));
    }
  }

  writeReport(runs, expected, new Date().toISOString(), inputs.length);
  console.log("Wrote results/bench.json");
}

await main();
