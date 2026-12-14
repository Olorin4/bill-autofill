import { checkCityPostalCode, toNominative } from "./postal";
import { FIELD_NAMES, type FieldName, type FormFields } from "./types";

const MSG = {
  required: "Υποχρεωτικό πεδίο.",
  postalCode: "Ο ΤΚ πρέπει να έχει 5 ψηφία.",
  checkDigit: "Λείπει το τελευταίο ψηφίο ελέγχου· επιβεβαιώστε με τον πελάτη.",
  supplyFormat: "Μη αναμενόμενη μορφή αριθμού παροχής.",
  homoglyphs: "Διορθώθηκαν λατινικοί χαρακτήρες.",
} as const;

/**
 * ΔΕΔΔΗΕ supply number: 1 area digit + 8 digits + 2 digits + 1 check digit,
 * printed as "D DDDDDDDD-DD D". Bills print it with varying spaces and hyphens,
 * and some omit the check digit. The check-digit algorithm is not public, so it
 * is not verified.
 */
export function normalizeSupplyNumber(raw: string): { value: string; warning: string | null } {
  const trimmed = raw.trim();
  const d = trimmed.replace(/\D/g, "");
  // Letters other than separators mean this is not a supply number (e.g. an RF code).
  const hasLetters = /\p{L}/u.test(trimmed);
  if (!hasLetters && d.length === 12) {
    return { value: `${d[0]} ${d.slice(1, 9)}-${d.slice(9, 11)} ${d[11]}`, warning: null };
  }
  if (!hasLetters && d.length === 11) {
    return { value: `${d[0]} ${d.slice(1, 9)}-${d.slice(9, 11)}`, warning: MSG.checkDigit };
  }
  return { value: trimmed, warning: MSG.supplyFormat };
}

const LATIN_TO_GREEK: Record<string, string> = {
  A: "Α", B: "Β", E: "Ε", Z: "Ζ", H: "Η", I: "Ι", K: "Κ", M: "Μ", N: "Ν", O: "Ο", P: "Ρ", T: "Τ", Y: "Υ", X: "Χ",
  a: "α", e: "ε", i: "ι", k: "κ", o: "ο", p: "ρ", x: "χ", y: "υ",
};

/** In words that contain Greek letters, replace Latin look-alike letters with Greek ones. */
export function fixHomoglyphs(text: string): { value: string; changed: boolean } {
  let changed = false;
  const value = text.replace(/\S+/g, (word) => {
    if (!/\p{Script=Greek}/u.test(word)) return word;
    return word.replace(/[A-Za-z]/g, (ch) => {
      const greek = LATIN_TO_GREEK[ch];
      if (!greek) return ch;
      changed = true;
      return greek;
    });
  });
  return { value, changed };
}

export interface ValidationResult {
  fields: FormFields;
  /** Shown to the user; do not block submit. */
  warnings: Record<FieldName, string[]>;
  /** Block submit. */
  errors: Partial<Record<FieldName, string>>;
  /**
   * Fields whose value failed a check that a better reading of the bill could fix:
   * any error, an unexpected supply number format, or a ΤΚ that doesn't match the
   * city. Not a missing check digit: that is how the bill is printed.
   */
  failed: FieldName[];
}

export function validateFields(input: Record<FieldName, string | null>): ValidationResult {
  const fields = {} as FormFields;
  const warnings = {} as Record<FieldName, string[]>;
  const errors: Partial<Record<FieldName, string>> = {};
  const failed = new Set<FieldName>();

  for (const name of FIELD_NAMES) {
    warnings[name] = [];
    let value = (input[name] ?? "").replace(/\s+/g, " ").trim();
    if (name === "fullName" || name === "address" || name === "city") {
      const fixed = fixHomoglyphs(value);
      if (fixed.changed) warnings[name].push(MSG.homoglyphs);
      value = fixed.value;
    }
    if (name === "city") value = toNominative(value);
    if (name === "postalCode") value = value.replace(/\s/g, "");
    if (name === "supplyNumber" && value) {
      const s = normalizeSupplyNumber(value);
      value = s.value;
      if (s.warning) warnings[name].push(s.warning);
      if (s.warning === MSG.supplyFormat) failed.add(name);
    }
    fields[name] = value;
    if (!value) errors[name] = MSG.required;
  }

  if (fields.postalCode && !/^\d{5}$/.test(fields.postalCode)) errors.postalCode = MSG.postalCode;
  if (!errors.postalCode && !errors.city) {
    const mismatch = checkCityPostalCode(fields.city, fields.postalCode);
    if (mismatch) {
      warnings.city.push(mismatch);
      failed.add("city");
    }
  }
  for (const name of Object.keys(errors) as FieldName[]) failed.add(name);
  return { fields, warnings, errors, failed: FIELD_NAMES.filter((n) => failed.has(n)) };
}
