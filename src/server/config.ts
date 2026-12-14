import type { Effort } from "../extract/claude";
import { PRICES } from "../extract/pricing";

export interface AppConfig {
  model: string;
  /** null = the second step is off. */
  fallbackModel: string | null;
  effort: Effort;
  host: string;
  port: number;
}

const EFFORTS: Effort[] = ["low", "medium", "high"];

/**
 * Read and check settings at startup, so a typo fails here with a clear message
 * instead of on every request after a paid model call.
 */
export function readConfig(env: Record<string, string | undefined>): AppConfig {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key.");

  const model = env.BILL_MODEL || "claude-haiku-5-5";
  // Unset → default; set but empty → second step off.
  const fallbackModel = env.BILL_FALLBACK_MODEL === undefined ? "claude-opus-5-5" : env.BILL_FALLBACK_MODEL || null;
  for (const m of [model, fallbackModel]) {
    if (m && !PRICES[m]) {
      throw new Error(`No price for model "${m}" in src/extract/pricing.ts. Add its list price there, or use one of: ${Object.keys(PRICES).join(", ")}.`);
    }
  }

  const effort = (env.BILL_EFFORT || "low") as Effort;
  if (!EFFORTS.includes(effort)) throw new Error(`BILL_EFFORT must be one of ${EFFORTS.join(", ")}; got "${env.BILL_EFFORT}".`);

  // Localhost by default: the server spends the owner's API key, and has no login.
  return { model, fallbackModel, effort, host: env.HOST || "127.0.0.1", port: Number(env.PORT || 4200) };
}
