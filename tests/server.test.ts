import { expect, test } from "vitest";
import { ExtractionError, type Extractor } from "../src/extract/claude";
import { createApp } from "../src/server/app";
import { fakeExtractor, tinyJpeg } from "./helpers/fakes";

/** The header the app's own page sends; a plain cross-site form cannot. */
const CLIENT = { "x-bill-autofill": "1" };

async function postFiles(app: ReturnType<typeof createApp>, files: { name: string; bytes: Uint8Array; type: string }[]) {
  const form = new FormData();
  for (const f of files) form.append("files", new File([Buffer.from(f.bytes)], f.name, { type: f.type }));
  return app.request("/api/extract", { method: "POST", body: form, headers: CLIENT });
}

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...CLIENT },
  body: JSON.stringify(body),
});

const good = { fullName: "ΚΑΡΑΓΙΑΝΝΗ ΜΑΡΙΑ", address: "ΣΜΥΡΝΗΣ 22", postalCode: "135 61", city: "ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", supplyNumber: "1-07214837-09" };

test("extract returns 200 with fields", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postFiles(app, [{ name: "a.jpg", bytes: await tinyJpeg(), type: "image/jpeg" }]);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.fields.address).toBe("ΜΑΚΕΔΟΝΙΑΣ 41");
  expect(body.metrics.cost.formula).toContain("€");
});

test("rejects bad file before calling the model", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const res = await postFiles(app, [{ name: "a.txt", bytes: new TextEncoder().encode("hello"), type: "text/plain" }]);
  expect(res.status).toBe(415);
  expect((await res.json()).error).toMatch(/PDF, JPG/);
  expect(calls.count).toBe(0);
});

test("extract without files returns 400", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await app.request("/api/extract", { method: "POST", body: new FormData(), headers: CLIENT });
  expect(res.status).toBe(400);
});

test("model failure returns 502 with manual-fill message", async () => {
  const failing: Extractor = async () => {
    throw new ExtractionError("refusal", "declined");
  };
  const app = createApp({ extract: failing, effort: "low" });
  const res = await postFiles(app, [{ name: "a.jpg", bytes: await tinyJpeg(), type: "image/jpeg" }]);
  expect(res.status).toBe(502);
  const body = await res.json();
  expect(body.error).toMatch(/χειροκίνητα/);
  expect(body.reason).toBe("refusal");
});

test("submit returns 422 with errors for empty city", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await app.request("/api/submit", json({ ...good, city: "" }));
  expect(res.status).toBe(422);
  expect((await res.json()).errors.city).toBe("Υποχρεωτικό πεδίο.");
});

test("submit returns 200 with normalized record", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await app.request("/api/submit", json(good));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(body.record).toMatchObject({ postalCode: "13561", supplyNumber: "1 07214837-09" });
  expect(body.warnings.supplyNumber).toHaveLength(1);
});

test("submit rejects a body that is not the form", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  expect((await app.request("/api/submit", json({ fullName: 3 }))).status).toBe(400);
  expect((await app.request("/api/submit", { method: "POST", headers: { "content-type": "application/json", ...CLIENT }, body: "{" })).status).toBe(400);
});

test("rejects an oversized upload before reading it", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const big = new Uint8Array(42 * 1024 * 1024);
  big.set([0xff, 0xd8, 0xff]);
  const res = await postFiles(app, [{ name: "big.jpg", bytes: big, type: "image/jpeg" }]);
  expect(res.status).toBe(413);
  expect((await res.json()).error).toMatch(/40 MB/);
  expect(calls.count).toBe(0);
});

test("a request without the app's header is refused before the model is called", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const form = new FormData();
  form.append("files", new File([await tinyJpeg()], "a.jpg", { type: "image/jpeg" }));
  const res = await app.request("/api/extract", { method: "POST", body: form });
  expect(res.status).toBe(403);
  expect(calls.count).toBe(0);
});

test("a foreign Host is refused when the server is local-only (DNS rebinding)", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low", allowedHosts: ["localhost", "127.0.0.1"] });
  const ok = await app.request("http://127.0.0.1:3000/api/submit", json({ ...good }));
  expect(ok.status).toBe(200);
  const res = await app.request("http://evil.example/api/submit", json({ ...good }));
  expect(res.status).toBe(403);
  expect(calls.count).toBe(0);
});
