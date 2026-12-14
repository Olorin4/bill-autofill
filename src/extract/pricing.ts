import type { CostBreakdown } from "./types";

export interface Price {
  /** USD per million input tokens. */
  inputPerMTok: number;
  /** USD per million output tokens. */
  outputPerMTok: number;
}

/**
 * Anthropic list prices, standard (non-batch) API, USD per million tokens.
 * Haiku 5.5's price applies to prompts up to 100,000 tokens; a bill is ~15,000.
 */
export const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
  "claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
  "claude-haiku-5-5": { inputPerMTok: 0.1, outputPerMTok: 0.5 },
};

export const PRICE_SOURCE =
  "https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-14)";

/** ECB euro reference rate: how many US dollars one euro buys. */
export const USD_PER_EUR = 1.0754;
export const FX_SOURCE = "ECB euro reference rate USD/EUR, 2026-12-14";

const int = new Intl.NumberFormat("en-US");
const usd4 = (n: number) => `$${n.toFixed(4)}`;
/** A price as a price list writes it: $4, $0.10, $0.825. */
const fmtPrice = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 6 })}`;

/** Cost of one call, with the calculation spelled out. */
export function computeCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  price?: Price,
  priceSource = PRICE_SOURCE,
): CostBreakdown {
  const p = price ?? PRICES[model];
  if (!p) throw new Error(`No price for model "${model}"; pass one explicitly.`);
  const usd = (inputTokens * p.inputPerMTok + outputTokens * p.outputPerMTok) / 1_000_000;
  const eur = usd / USD_PER_EUR;
  const formula =
    `(${int.format(inputTokens)} × ${fmtPrice(p.inputPerMTok)} + ${int.format(outputTokens)} × ${fmtPrice(p.outputPerMTok)})` +
    ` / 1,000,000 = ${usd4(usd)} → ${usd4(usd)} / ${USD_PER_EUR} USD/EUR = €${eur.toFixed(4)}`;
  return { usd, eur, formula, priceSource: price ? priceSource : PRICE_SOURCE, fxSource: FX_SOURCE };
}

/** Total of several calls for one bill, keeping each calculation visible. */
export function sumCosts(costs: CostBreakdown[]): CostBreakdown {
  if (costs.length === 1) return costs[0]!;
  const usd = costs.reduce((n, c) => n + c.usd, 0);
  const eur = costs.reduce((n, c) => n + c.eur, 0);
  const formula = `${costs.map((c) => c.formula).join("; ")}; total ${usd4(usd)} = €${eur.toFixed(4)}`;
  return { usd, eur, formula, priceSource: costs[0]!.priceSource, fxSource: costs[0]!.fxSource };
}
