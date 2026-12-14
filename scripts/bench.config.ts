/**
 * Models compared by `npm run bench`. Claude models go through the Anthropic API;
 * the others through OpenRouter. Non-Claude IDs were picked on 2026-12-14 from
 * OpenRouter's models list: the newest Gemini Flash, Gemini 3.5 Flash-Lite (the
 * cheapest Gemini tier), and OpenAI's low-cost tier, all with image input and
 * structured outputs.
 */
export const BENCH_MODELS: { id: string; provider: "anthropic" | "openrouter" }[] = [
  { id: "claude-opus-5-5", provider: "anthropic" },
  { id: "claude-sonnet-5-5", provider: "anthropic" },
  { id: "claude-haiku-5-5", provider: "anthropic" },
  { id: "google/gemini-3.8-flash", provider: "openrouter" },
  { id: "google/gemini-3.5-flash-lite", provider: "openrouter" },
  { id: "openai/gpt-6-luna", provider: "openrouter" },
];

/** Effort for Claude models; the app's default. */
export const BENCH_EFFORT = "low" as const;

/** Output tokens assumed per bill for the cost estimate (thinking included). */
export const ESTIMATED_OUTPUT_TOKENS = 1500;

/** The app's two-step setup, shown as an extra row computed from the runs above. */
export const CASCADE = { primary: "claude-haiku-5-5", fallback: "claude-opus-5-5" } as const;
