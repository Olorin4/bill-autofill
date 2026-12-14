import { ExtractionError, type Extractor, type ModelCall } from "./claude";
import { prepareBill, type UploadedFile } from "./ingest";
import { normalizeGreek } from "./postal";
import { computeCost, sumCosts } from "./pricing";
import { FIELD_NAMES, type ExtractResponse, type FieldMeta, type FieldName, type StepMetrics } from "./types";
import type { ModelExtraction } from "./schema";
import { fixHomoglyphs, validateFields, type ValidationResult } from "./validate";

const ARREARS_WARNING =
  "Υπάρχει ανεξόφλητο υπόλοιπο ή ειδοποίηση διακοπής· ελέγξτε πριν την αλλαγή παρόχου.";
const fathersNameWarning = (name: string) =>
  `Το όνομα του πελάτη περιέχει το πατρώνυμο (${name}). Να επιβεβαιωθεί το πραγματικό πρώτο όνομα.`;
const mailingWarning = (address: string) =>
  `Η διεύθυνση αλληλογραφίας (${address}) διαφέρει από τη διεύθυνση παροχής. Χρησιμοποιήθηκε η διεύθυνση παροχής.`;

/**
 * The model's free-text notes, minus any that repeat what the code already warns about in fixed
 * wording (the father's name, the mailing address), with Latin look-alike letters corrected.
 */
function modelNotes(x: ModelExtraction): string[] {
  const father = x.fathersName?.trim() ? normalizeGreek(x.fathersName) : null;
  const repeats = (note: string) => {
    const n = normalizeGreek(note);
    if (father && (n.includes(father) || n.includes("ΠΑΤΡΩΝΥΜ"))) return true;
    return Boolean(x.mailingAddress?.trim()) && n.includes("ΑΛΛΗΛΟΓΡΑΦ");
  };
  return x.notes.filter((note) => !repeats(note)).map((note) => fixHomoglyphs(note).value);
}

const FALLBACK_FAILED = "Ο έλεγχος με το δεύτερο μοντέλο απέτυχε· ελέγξτε προσεκτικά τα επισημασμένα πεδία.";

export interface ExtractDeps {
  /** Reads every bill. */
  extract: Extractor;
  /** Rereads the bill only when a field fails a check or the first call fails. */
  fallback?: Extractor;
  effort: string;
}

const check = (call: ModelCall): ValidationResult =>
  validateFields(Object.fromEntries(FIELD_NAMES.map((n) => [n, call.extraction[n].value])) as Record<FieldName, string | null>);

const step = (call: ModelCall): StepMetrics => ({
  model: call.model,
  latencyMs: call.latencyMs,
  inputTokens: call.inputTokens,
  outputTokens: call.outputTokens,
  cost: computeCost(call.model, call.inputTokens, call.outputTokens),
});

/** Upload → page images → model (→ fallback model) → validated form, with timing, tokens and cost. */
export async function runExtraction(files: UploadedFile[], deps: ExtractDeps): Promise<ExtractResponse> {
  const bill = await prepareBill(files);
  const steps: StepMetrics[] = [];
  const extraWarnings: string[] = [];

  let call: ModelCall | null = null;
  let reasons: string[] = [];
  try {
    call = await deps.extract(bill);
    steps.push(step(call));
  } catch (e) {
    if (!(e instanceof ExtractionError) || !deps.fallback) throw e;
    reasons = [e.reason];
  }

  let checked = call ? check(call) : null;
  if (checked && deps.fallback && checked.failed.length > 0) reasons = checked.failed;

  let escalation: { from: string; reasons: string[] } | null = null;
  if (deps.fallback && reasons.length > 0) {
    const from = call?.model ?? steps[0]?.model ?? "primary";
    try {
      const second = await deps.fallback(bill);
      steps.push(step(second));
      call = second;
      checked = check(second);
      escalation = { from, reasons };
    } catch (e) {
      // Nothing to fall back to: report the failure as the first call would have.
      if (!call) throw e;
      extraWarnings.push(FALLBACK_FAILED);
    }
  }

  const x = call!.extraction;
  const c = checked!;
  const fieldMeta = {} as Record<FieldName, FieldMeta>;
  for (const n of FIELD_NAMES) {
    const error = c.errors[n];
    fieldMeta[n] = {
      confidence: x[n].value === null ? "missing" : x[n].confidence,
      sourceLabel: x[n].sourceLabel,
      // On extract nothing blocks yet: errors are shown as warnings for the user to fix.
      warnings: [...c.warnings[n], ...(error ? [error] : [])],
    };
  }

  const warnings = [
    ...bill.warnings,
    ...(x.fathersName?.trim() ? [fathersNameWarning(x.fathersName.trim())] : []),
    ...(x.mailingAddress?.trim() ? [mailingWarning(x.mailingAddress.trim())] : []),
    ...modelNotes(x),
    ...(x.arrearsNotice ? [ARREARS_WARNING] : []),
    ...extraWarnings,
  ];
  const sum = (pick: (s: StepMetrics) => number) => steps.reduce((n, s) => n + pick(s), 0);

  return {
    fields: c.fields,
    fieldMeta,
    warnings,
    supplier: x.supplier,
    pageCount: bill.pages.length,
    metrics: {
      model: call!.model,
      effort: deps.effort,
      latencyMs: sum((s) => s.latencyMs),
      preprocessMs: bill.preprocessMs,
      inputTokens: sum((s) => s.inputTokens),
      outputTokens: sum((s) => s.outputTokens),
      cost: sumCosts(steps.map((s) => s.cost)),
      steps,
      escalation,
    },
  };
}
