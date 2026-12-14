import { expect, test } from "vitest";
import type { FieldMeta, FieldName } from "../src/extract/types";
import { clearFieldFeedback } from "../src/web/feedback";

const meta = (warnings: string[]): FieldMeta => ({ confidence: "low", sourceLabel: "Δ/νση Μετρητή", warnings });

test("editing a field clears its warnings and error, keeps the others", () => {
  const all = {
    fullName: meta([]),
    address: meta([]),
    postalCode: meta(["Ο ΤΚ πρέπει να έχει 5 ψηφία."]),
    city: meta(["Υποχρεωτικό πεδίο."]),
    supplyNumber: meta([]),
  } as Record<FieldName, FieldMeta>;
  const r = clearFieldFeedback(all, { postalCode: "x", city: "y" }, "postalCode");
  expect(r.meta!.postalCode).toEqual({ confidence: "high", sourceLabel: "Δ/νση Μετρητή", warnings: [] });
  expect(r.meta!.city.warnings).toEqual(["Υποχρεωτικό πεδίο."]);
  expect(r.errors).toEqual({ city: "y" });
});

test("works before any extraction (no meta)", () => {
  expect(clearFieldFeedback(null, { city: "y" }, "city")).toEqual({ meta: null, errors: {} });
});
