import { expect, test } from "vitest";
import { normalizeForScore, scoreBill, scoreField } from "../scripts/lib/score";

const bill2City = ["ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", "ΑΓ ΑΝΑΡΓΥΡΟΙ"];

test("normalizes case, accents and punctuation", () => {
  expect(normalizeForScore("  Αγ. Ανάργυροι ")).toBe("ΑΓ ΑΝΑΡΓΥΡΟΙ");
});

test("name matches regardless of case, accents and order", () => {
  expect(scoreField("fullName", "Παπαδάκης Νικόλαος", ["ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ"])).toBe(true);
  expect(scoreField("fullName", "ΝΙΚΟΛΑΟΣ ΠΑΠΑΔΑΚΗΣ", ["ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ"])).toBe(true);
  expect(scoreField("fullName", "ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΣ", ["ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ"])).toBe(false);
});

test("supply number compares digits only", () => {
  expect(scoreField("supplyNumber", "1 00527419-03 6", ["100527419036"])).toBe(true);
  expect(scoreField("supplyNumber", "1 00527419-03", ["100527419036"])).toBe(false);
});

test("mailing address does not count as supply address", () => {
  expect(scoreField("address", "ΣΜΥΡΝΗΣ 14", ["ΣΜΥΡΝΗΣ 22"])).toBe(false);
  expect(scoreField("address", "Σμύρνης 22", ["ΣΜΥΡΝΗΣ 22"])).toBe(true);
});

test("any accepted value counts", () => {
  expect(scoreField("city", "Αγ. Ανάργυροι", bill2City)).toBe(true);
  expect(scoreField("city", "ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", bill2City)).toBe(true);
  expect(scoreField("city", "ΑΘΗΝΑ", bill2City)).toBe(false);
});

test("scoreBill scores all five fields", () => {
  const r = scoreBill(
    { fullName: "Α Β", address: "Χ 1", postalCode: "12345", city: "Υ", supplyNumber: "1 23456789-01 2" },
    { fullName: ["Β Α"], address: ["Χ 1"], postalCode: ["12345"], city: ["Ζ"], supplyNumber: ["123456789012"] },
  );
  expect(r).toEqual({ fullName: true, address: true, postalCode: true, city: false, supplyNumber: true });
});
