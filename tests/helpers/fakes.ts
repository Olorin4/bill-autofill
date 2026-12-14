import sharp from "sharp";
import { ExtractionError, type Extractor, type ModelCall } from "../../src/extract/claude";
import type { ModelExtraction } from "../../src/extract/schema";

export const field = (value: string | null, confidence: "high" | "low" = "high") => ({
  value,
  sourceLabel: value === null ? null : "Διεύθυνση Παροχής",
  confidence,
});

/** Bill 3 as a correct model would read it. */
export function sampleExtraction(overrides: Partial<ModelExtraction> = {}): ModelExtraction {
  return {
    fullName: field("ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ"),
    address: field("ΜΑΚΕΔΟΝΙΑΣ 41"),
    postalCode: field("55134"),
    city: field("ΘΕΣΣΑΛΟΝΙΚΗ"),
    supplyNumber: field("221849307-02 5"),
    supplier: "Protergia",
    fathersName: "ΑΝΔΡΕΑΣ",
    mailingAddress: "ΜΑΚΕΔΟΝΙΑΣ 41, 55134 ΚΑΛΑΜΑΡΙΑ",
    arrearsNotice: false,
    notes: [],
    ...overrides,
  };
}

/** An extractor that returns a fixed answer and counts its calls. */
export function fakeExtractor(extraction: ModelExtraction = sampleExtraction(), model = "claude-opus-5-5") {
  const calls = { count: 0 };
  const extract: Extractor = async (): Promise<ModelCall> => {
    calls.count++;
    return { extraction, model, inputTokens: 10_000, outputTokens: 500, latencyMs: 1234 };
  };
  return { extract, calls };
}

export const tinyJpeg = () =>
  sharp({ create: { width: 60, height: 80, channels: 3, background: { r: 255, g: 255, b: 255 } } }).jpeg().toBuffer();

/** An extractor that always fails the way the model can fail. */
export function failingExtractor(reason: "refusal" | "max_tokens" | "unparseable" | "api" = "api") {
  const calls = { count: 0 };
  const extract: Extractor = async () => {
    calls.count++;
    throw new ExtractionError(reason, `fake ${reason}`);
  };
  return { extract, calls };
}
