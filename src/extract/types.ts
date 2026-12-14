/** The five form fields, in display order. */
export const FIELD_NAMES = ["fullName", "address", "postalCode", "city", "supplyNumber"] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

export type FormFields = Record<FieldName, string>;

/** "missing" = the model found no value for the field. */
export type Confidence = "high" | "low" | "missing";

export interface FieldMeta {
  confidence: Confidence;
  /** The printed label the value was found under, e.g. "Διεύθυνση Παροχής". */
  sourceLabel: string | null;
  warnings: string[];
}

export interface CostBreakdown {
  usd: number;
  eur: number;
  /** The calculation written out, so a reader can check it by hand. */
  formula: string;
  priceSource: string;
  fxSource: string;
}

/** One model call. With the two-step setup there can be two. */
export interface StepMetrics {
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cost: CostBreakdown;
}

/** Totals over every model call for one bill. */
export interface CallMetrics {
  /** The model whose answer filled the form. */
  model: string;
  effort: string;
  /** Wall-clock time of the model API call only. */
  latencyMs: number;
  /** Time spent rasterizing and resizing pages before the call. */
  preprocessMs: number;
  inputTokens: number;
  /** Includes thinking tokens: they are billed as output. */
  outputTokens: number;
  cost: CostBreakdown;
  steps: StepMetrics[];
  /** Set when the bill went to the fallback model: which fields failed, or why the first call failed. */
  escalation: { from: string; reasons: string[] } | null;
}

export interface ExtractResponse {
  fields: FormFields;
  fieldMeta: Record<FieldName, FieldMeta>;
  /** Warnings about the bill as a whole (arrears, truncated PDF, model notes). */
  warnings: string[];
  supplier: string | null;
  pageCount: number;
  metrics: CallMetrics;
}
