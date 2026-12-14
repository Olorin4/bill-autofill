import { expect, test } from "vitest";
import { runExtraction } from "../src/extract/pipeline";
import { fakeExtractor, field, sampleExtraction, tinyJpeg } from "./helpers/fakes";

const upload = async () => [{ name: "page.jpg", bytes: await tinyJpeg() }];

test("uses model fields and formats supply number", async () => {
  const r = await runExtraction(await upload(), { extract: fakeExtractor().extract, effort: "low" });
  expect(r.fields).toEqual({
    fullName: "ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ",
    address: "ΜΑΚΕΔΟΝΙΑΣ 41",
    postalCode: "55134",
    city: "ΘΕΣΣΑΛΟΝΙΚΗ",
    supplyNumber: "2 21849307-02 5",
  });
  expect(r.fieldMeta.address).toEqual({ confidence: "high", sourceLabel: "Διεύθυνση Παροχής", warnings: [] });
  expect(r.supplier).toBe("Protergia");
  expect(r.pageCount).toBe(1);
});

test("null field becomes empty with confidence missing and a required warning", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ city: field(null) }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.fields.city).toBe("");
  expect(r.fieldMeta.city.confidence).toBe("missing");
  expect(r.fieldMeta.city.warnings).toContain("Υποχρεωτικό πεδίο.");
});

test("low confidence is passed through", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ supplyNumber: field("221849307-02 5", "low") }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.fieldMeta.supplyNumber.confidence).toBe("low");
});

test("arrears notice and model notes become general warnings", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ arrearsNotice: true, notes: ["Ο αριθμός παροχής διαβάστηκε από τη δεύτερη σελίδα."] }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toContain("Ο αριθμός παροχής διαβάστηκε από τη δεύτερη σελίδα.");
  expect(r.warnings.some((w) => w.includes("ανεξόφλητο"))).toBe(true);
});

test("a father's name in the holder's name gets one fixed warning, in the code's own words", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ fathersName: "ΑΝΔΡΕΑΣ", mailingAddress: null, notes: [] }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toEqual(["Το όνομα του πελάτη περιέχει το πατρώνυμο (ΑΝΔΡΕΑΣ). Να επιβεβαιωθεί το πραγματικό πρώτο όνομα."]);
});

test("model notes that repeat the father's name are dropped, other notes are kept", async () => {
  const notes = [
    "Πατρώνυμο: ΑΝΔΡΕΑΣ",
    "Το όνομα του πελάτη είναι τριμερές (ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ-ΚΩΝΣΤΑΝΤΙΝΟΣ).",
    "Η διεύθυνση αλληλογραφίας διαφέρει.",
  ];
  const { extract } = fakeExtractor(sampleExtraction({ fathersName: "ΑΝΔΡΕΑΣ", mailingAddress: null, notes }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toEqual([
    "Το όνομα του πελάτη περιέχει το πατρώνυμο (ΑΝΔΡΕΑΣ). Να επιβεβαιωθεί το πραγματικό πρώτο όνομα.",
    "Η διεύθυνση αλληλογραφίας διαφέρει.",
  ]);
});

test("without a father's name, notes pass through untouched", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ fathersName: null, mailingAddress: null, notes: ["Πατρώνυμο δεν αναγράφεται."] }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toEqual(["Πατρώνυμο δεν αναγράφεται."]);
});

test("a different mailing address gets one fixed warning; model notes about it are dropped", async () => {
  const notes = [
    "Η διεύθυνση αλληλογραφίας διαφέρει από τη διεύθυνση παροχής: η αλληλογραφία αναφέρει ΚΑΛΑΜΑΡΙΑ. Xρησιμοποιήθηκε η διεύθυνση παροχής",
    "Η διεύθυνση παροχής και η διεύθυνση αλληλογραφίας δίνουν διαφορετική περιοχή για τον ΤΚ 55134.",
  ];
  const { extract } = fakeExtractor(
    sampleExtraction({ fathersName: null, mailingAddress: "ΜΑΚΕΔΟΝΙΑΣ 41, 55134 ΚΑΛΑΜΑΡΙΑ", notes }),
  );
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toEqual([
    "Η διεύθυνση αλληλογραφίας (ΜΑΚΕΔΟΝΙΑΣ 41, 55134 ΚΑΛΑΜΑΡΙΑ) διαφέρει από τη διεύθυνση παροχής. Χρησιμοποιήθηκε η διεύθυνση παροχής.",
  ]);
});

test("Latin look-alike letters in a model note are corrected", async () => {
  const { extract } = fakeExtractor(sampleExtraction({ fathersName: null, mailingAddress: null, notes: ["Xρησιμοποιήθηκε ο αριθμός της πρώτης σελίδας."] }));
  const r = await runExtraction(await upload(), { extract, effort: "low" });
  expect(r.warnings).toEqual(["Χρησιμοποιήθηκε ο αριθμός της πρώτης σελίδας."]);
});

test("metrics include tokens, timing and the cost formula", async () => {
  const r = await runExtraction(await upload(), { extract: fakeExtractor().extract, effort: "low" });
  expect(r.metrics).toMatchObject({ model: "claude-opus-5-5", effort: "low", latencyMs: 1234, inputTokens: 10_000, outputTokens: 500 });
  expect(r.metrics.preprocessMs).toBeGreaterThanOrEqual(0);
  expect(r.metrics.cost.usd).toBeCloseTo(0.05);
  expect(r.metrics.cost.formula).toContain("10,000 × $4");
});
