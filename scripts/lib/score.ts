import { FIELD_NAMES, type FieldName, type FormFields } from "../../src/extract/types";

export type Expected = Record<FieldName, string[]>;

/** Uppercase, accents removed, punctuation and repeated spaces collapsed. */
export function normalizeForScore(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const sortedTokens = (s: string) => normalizeForScore(s).split(" ").sort().join(" ");
const digits = (s: string) => s.replace(/\D/g, "");

/** The scoring rules fixed in docs/design.md before any model was run. */
export function scoreField(field: FieldName, got: string, accepted: string[]): boolean {
  const key = field === "fullName" ? sortedTokens : field === "supplyNumber" ? digits : normalizeForScore;
  const g = key(got);
  return g !== "" && accepted.some((a) => key(a) === g);
}

export function scoreBill(got: FormFields, expected: Expected): Record<FieldName, boolean> {
  return Object.fromEntries(FIELD_NAMES.map((f) => [f, scoreField(f, got[f], expected[f])])) as Record<FieldName, boolean>;
}
