import { expect, test } from "vitest";
import { checkCityPostalCode, toNominative } from "../src/extract/postal";
import { fixHomoglyphs, normalizeSupplyNumber, validateFields } from "../src/extract/validate";

test("formats 12-digit supply number", () =>
  expect(normalizeSupplyNumber("221849307-02 5")).toEqual({ value: "2 21849307-02 5", warning: null }));

test("keeps 11-digit supply number and warns", () => {
  const r = normalizeSupplyNumber("1-07214837-09");
  expect(r.value).toBe("1 07214837-09");
  expect(r.warning).toMatch(/ψηφίο ελέγχου/);
});

test("flags non-supply-number digit strings", () => {
  expect(normalizeSupplyNumber("0000001021586407").warning).toMatch(/Μη αναμενόμενη/); // account no.
  expect(normalizeSupplyNumber("RF29090255800001072148370").warning).toMatch(/Μη αναμενόμενη/);
});

test("converts Latin homoglyphs in Greek words", () => {
  // Latin A, H, N around a Greek Θ
  expect(fixHomoglyphs("AΘHNA")).toEqual({ value: "ΑΘΗΝΑ", changed: true });
  expect(fixHomoglyphs("nrg fixed")).toEqual({ value: "nrg fixed", changed: false });
});

test("city/postcode plausibility", () => {
  expect(checkCityPostalCode("ΑΘΗΝΑ", "11362")).toBeNull();
  expect(checkCityPostalCode("Θεσσαλονίκης", "55134")).toBeNull();
  expect(checkCityPostalCode("ΚΑΛΑΜΑΡΙΑ", "55134")).toBeNull();
  expect(checkCityPostalCode("ΑΘΗΝΑ", "55134")).toMatch(/δεν ταιριάζει/);
  expect(checkCityPostalCode("ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", "13561")).toBeNull();
});

test("a known city in the genitive is written in the nominative", () => {
  expect(toNominative("ΘΕΣΣΑΛΟΝΙΚΗΣ")).toBe("ΘΕΣΣΑΛΟΝΙΚΗ");
  expect(toNominative("Θεσσαλονίκης")).toBe("ΘΕΣΣΑΛΟΝΙΚΗ");
  expect(toNominative("ΚΑΛΑΜΑΡΙΑΣ")).toBe("ΚΑΛΑΜΑΡΙΑ");
  expect(toNominative("ΑΘΗΝΩΝ")).toBe("ΑΘΗΝΑ");
  expect(toNominative("ΑΘΗΝΑΙΩΝ")).toBe("ΑΘΗΝΑ");
  expect(toNominative("ΠΕΙΡΑΙΩΣ")).toBe("ΠΕΙΡΑΙΑΣ");
  expect(toNominative("ΠΑΤΡΩΝ")).toBe("ΠΑΤΡΑ");
  expect(toNominative("ΗΡΑΚΛΕΙΟΥ")).toBe("ΗΡΑΚΛΕΙΟ");
});

test("a nominative or unknown city is left as written", () => {
  expect(toNominative("ΘΕΣΣΑΛΟΝΙΚΗ")).toBe("ΘΕΣΣΑΛΟΝΙΚΗ");
  expect(toNominative("ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ")).toBe("ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ");
  expect(toNominative("Νέα Σμύρνη")).toBe("Νέα Σμύρνη");
});

test("validateFields returns the city in the nominative and still checks its ΤΚ", () => {
  const ok = validateFields({ fullName: "Α Β", address: "Χ 1", postalCode: "55134", city: "ΘΕΣΣΑΛΟΝΙΚΗΣ", supplyNumber: "100527419036" });
  expect(ok.fields.city).toBe("ΘΕΣΣΑΛΟΝΙΚΗ");
  expect(ok.failed).toEqual([]);
  const bad = validateFields({ fullName: "Α Β", address: "Χ 1", postalCode: "55134", city: "ΑΘΗΝΩΝ", supplyNumber: "100527419036" });
  expect(bad.fields.city).toBe("ΑΘΗΝΑ");
  expect(bad.failed).toEqual(["city"]);
});

test("validateFields: errors block, warnings do not", () => {
  const r = validateFields({
    fullName: "Α Β",
    address: "ΣΜΥΡΝΗΣ 22",
    postalCode: "135 61",
    city: null,
    supplyNumber: "1-07214837-09",
  });
  expect(r.fields.postalCode).toBe("13561");
  expect(r.errors.city).toBe("Υποχρεωτικό πεδίο.");
  expect(r.errors.postalCode).toBeUndefined();
  expect(r.warnings.supplyNumber).toHaveLength(1);
});

test("validateFields: postcode must have 5 digits", () => {
  const r = validateFields({ fullName: "Α", address: "Β 1", postalCode: "1356", city: "ΑΘΗΝΑ", supplyNumber: "100527419036" });
  expect(r.errors.postalCode).toBe("Ο ΤΚ πρέπει να έχει 5 ψηφία.");
});

test("validateFields: homoglyph fix is applied and flagged", () => {
  const r = validateFields({ fullName: "AΝΝΑ", address: "Β 1", postalCode: "11362", city: "ΑΘΗΝΑ", supplyNumber: "100527419036" });
  expect(r.fields.fullName).toBe("ΑΝΝΑ");
  expect(r.warnings.fullName).toContain("Διορθώθηκαν λατινικοί χαρακτήρες.");
});

test("failed lists fields a stronger reader could fix", () => {
  const ok = validateFields({ fullName: "Α Β", address: "Χ 1", postalCode: "11362", city: "ΑΘΗΝΑ", supplyNumber: "1-07214837-09" });
  expect(ok.failed).toEqual([]); // a missing check digit is a property of the bill, not a failure

  const bad = validateFields({ fullName: "", address: "Χ 1", postalCode: "1136", city: "ΑΘΗΝΑ", supplyNumber: "0000001021586407" });
  expect(bad.failed).toEqual(["fullName", "postalCode", "supplyNumber"]);

  const mismatch = validateFields({ fullName: "Α", address: "Χ 1", postalCode: "55134", city: "ΑΘΗΝΑ", supplyNumber: "100527419036" });
  expect(mismatch.failed).toEqual(["city"]);
});
