import { FIELD_NAMES, type FieldName, type FormFields } from "../../src/extract/types";
import { validateFields } from "../../src/extract/validate";
import type { Expected } from "./score";

export interface BenchRun {
  model: string;
  bill: string;
  /** "original" or a photo variant name. */
  variant: string;
  fields: FormFields | null;
  correct: Record<FieldName, boolean> | null;
  latencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  eur: number;
  error: string | null;
  /** Simulated two-step rows only: whether the bill went to the fallback model. */
  escalated?: boolean;
}

export interface ModelSummary {
  model: string;
  originalsCorrect: number;
  originalsTotal: number;
  variantsCorrect: number;
  variantsTotal: number;
  errors: number;
  medianLatencyMs: number | null;
  meanInputTokens: number;
  meanOutputTokens: number;
  meanEurPerBill: number;
}

const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const countCorrect = (r: BenchRun) => (r.correct ? FIELD_NAMES.filter((f) => r.correct![f]).length : 0);

/** Per model: accuracy (an error scores 0 of 5), median latency, and means over successful calls. */
export function summarize(runs: BenchRun[]): ModelSummary[] {
  const models = [...new Set(runs.map((r) => r.model))];
  return models.map((model) => {
    const mine = runs.filter((r) => r.model === model);
    const originals = mine.filter((r) => r.variant === "original");
    const variants = mine.filter((r) => r.variant !== "original");
    const ok = mine.filter((r) => !r.error);
    return {
      model,
      originalsCorrect: originals.reduce((n, r) => n + countCorrect(r), 0),
      originalsTotal: originals.length * FIELD_NAMES.length,
      variantsCorrect: variants.reduce((n, r) => n + countCorrect(r), 0),
      variantsTotal: variants.length * FIELD_NAMES.length,
      errors: mine.length - ok.length,
      medianLatencyMs: median(ok.map((r) => r.latencyMs!)),
      meanInputTokens: Math.round(mean(ok.map((r) => r.inputTokens))),
      meanOutputTokens: Math.round(mean(ok.map((r) => r.outputTokens))),
      meanEurPerBill: mean(ok.map((r) => r.eur)),
    };
  });
}

/**
 * The two-step setup (primary model, fallback only when a field fails a check),
 * computed from runs already made: no extra API calls. Latency and cost of an
 * escalated bill are the sum of both calls, as in the app.
 */
export function simulateCascade(runs: BenchRun[], primary: string, fallback: string, label: string): BenchRun[] {
  const key = (r: BenchRun) => `${r.bill}/${r.variant}`;
  const second = new Map(runs.filter((r) => r.model === fallback).map((r) => [key(r), r]));
  return runs
    .filter((r) => r.model === primary)
    .map((p) => {
      const failed = p.error !== null || validateFields(p.fields!).failed.length > 0;
      const f = second.get(key(p));
      if (!failed || !f) return { ...p, model: label, escalated: false };
      return {
        ...f,
        model: label,
        latencyMs: f.latencyMs === null ? null : (p.latencyMs ?? 0) + f.latencyMs,
        inputTokens: p.inputTokens + f.inputTokens,
        outputTokens: p.outputTokens + f.outputTokens,
        usd: p.usd + f.usd,
        eur: p.eur + f.eur,
        escalated: true,
      };
    });
}

export function renderMarkdown(runs: BenchRun[], expected: Record<string, Expected>, header: string[]): string {
  const out = [...header, ""];
  out.push("## Per model", "");
  out.push("| Model | Originals | Photo variants | Errors | Median latency | Mean tokens in / out | Mean € per bill |");
  out.push("|---|---|---|---|---|---|---|");
  for (const s of summarize(runs)) {
    const pct = (a: number, b: number) => `${a}/${b} (${b ? Math.round((100 * a) / b) : 0}%)`;
    out.push(
      `| ${s.model} | ${pct(s.originalsCorrect, s.originalsTotal)} | ${pct(s.variantsCorrect, s.variantsTotal)} | ${s.errors} | ` +
        `${s.medianLatencyMs === null ? "–" : (s.medianLatencyMs / 1000).toFixed(1) + " s"} | ` +
        `${s.meanInputTokens.toLocaleString("en-US")} / ${s.meanOutputTokens.toLocaleString("en-US")} | €${s.meanEurPerBill.toFixed(4)} |`,
    );
  }

  out.push("", "## Per field (correct / runs, originals and variants together)", "");
  out.push(`| Model | ${FIELD_NAMES.join(" | ")} |`, `|---|${FIELD_NAMES.map(() => "---").join("|")}|`);
  for (const model of [...new Set(runs.map((r) => r.model))]) {
    const mine = runs.filter((r) => r.model === model);
    const cells = FIELD_NAMES.map((f) => `${mine.filter((r) => r.correct?.[f]).length}/${mine.length}`);
    out.push(`| ${model} | ${cells.join(" | ")} |`);
  }

  out.push("", "## Every wrong value", "");
  const wrong = runs.flatMap((r) =>
    r.error
      ? [`| ${r.model} | ${r.bill} | ${r.variant} | (all) | error: ${r.error.replace(/\|/g, "/").slice(0, 80)} | |`]
      : FIELD_NAMES.filter((f) => !r.correct![f]).map(
          (f) => `| ${r.model} | ${r.bill} | ${r.variant} | ${f} | ${r.fields![f] || "(empty)"} | ${expected[r.bill]![f].join(" / ")} |`,
        ),
  );
  if (wrong.length === 0) out.push("None.");
  else out.push("| Model | Bill | Variant | Field | Got | Expected |", "|---|---|---|---|---|---|", ...wrong);
  return out.join("\n") + "\n";
}
