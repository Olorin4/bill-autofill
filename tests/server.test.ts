import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { expect, test } from "vitest";
import { ExtractionError, type Extractor } from "../src/extract/claude";
import { createApp } from "../src/server/app";
import { fakeExtractor, tinyJpeg } from "./helpers/fakes";

/** The header the app's own page sends; a plain cross-site form cannot. */
const CLIENT = { "x-bill-autofill": "1" };

type App = ReturnType<typeof createApp>;

function postFiles(app: App, files: { name: string; bytes: Uint8Array; type: string }[]) {
  const req = request(app).post("/api/extract").set(CLIENT);
  for (const f of files) req.attach("files", Buffer.from(f.bytes), { filename: f.name, contentType: f.type });
  return req;
}

const postJson = (app: App, path: string, body: unknown) => request(app).post(path).set(CLIENT).send(body as object);

const good = { fullName: "ΚΑΡΑΓΙΑΝΝΗ ΜΑΡΙΑ", address: "ΣΜΥΡΝΗΣ 22", postalCode: "135 61", city: "ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", supplyNumber: "1-07214837-09" };

test("extract returns 200 with fields", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postFiles(app, [{ name: "a.jpg", bytes: await tinyJpeg(), type: "image/jpeg" }]);
  expect(res.status).toBe(200);
  expect(res.body.fields.address).toBe("ΜΑΚΕΔΟΝΙΑΣ 41");
  expect(res.body.metrics.cost.formula).toContain("€");
});

test("rejects bad file before calling the model", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const res = await postFiles(app, [{ name: "a.txt", bytes: new TextEncoder().encode("hello"), type: "text/plain" }]);
  expect(res.status).toBe(415);
  expect(res.body.error).toMatch(/PDF, JPG/);
  expect(calls.count).toBe(0);
});

test("extract without files returns 400", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await request(app).post("/api/extract").set(CLIENT).field("note", "no files here");
  expect(res.status).toBe(400);
});

test("model failure returns 502 with manual-fill message", async () => {
  const failing: Extractor = async () => {
    throw new ExtractionError("refusal", "declined");
  };
  const app = createApp({ extract: failing, effort: "low" });
  const res = await postFiles(app, [{ name: "a.jpg", bytes: await tinyJpeg(), type: "image/jpeg" }]);
  expect(res.status).toBe(502);
  expect(res.body.error).toMatch(/χειροκίνητα/);
  expect(res.body.reason).toBe("refusal");
});

test("submit returns 422 with errors for empty city", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postJson(app, "/api/submit", { ...good, city: "" });
  expect(res.status).toBe(422);
  expect(res.body.errors.city).toBe("Υποχρεωτικό πεδίο.");
});

test("submit returns 200 with normalized record", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postJson(app, "/api/submit", good);
  expect(res.status).toBe(200);
  expect(res.body.ok).toBe(true);
  expect(res.body.record).toMatchObject({ postalCode: "13561", supplyNumber: "1 07214837-09" });
  expect(res.body.warnings.supplyNumber).toHaveLength(1);
});

test("submit rejects a body that is not the form", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  expect((await postJson(app, "/api/submit", { fullName: 3 })).status).toBe(400);
  const broken = await request(app).post("/api/submit").set(CLIENT).set("content-type", "application/json").send("{");
  expect(broken.status).toBe(400);
  expect(broken.body.ok).toBe(false);
});

test("submit rejects an oversized body", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postJson(app, "/api/submit", { ...good, fullName: "Α".repeat(20_000) });
  expect(res.status).toBe(413);
  expect(res.body.ok).toBe(false);
});

test("rejects an oversized upload before reading it", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const big = new Uint8Array(42 * 1024 * 1024);
  big.set([0xff, 0xd8, 0xff]);
  const res = await postFiles(app, [{ name: "big.jpg", bytes: big, type: "image/jpeg" }]);
  expect(res.status).toBe(413);
  expect(res.body.error).toMatch(/40 MB/);
  expect(calls.count).toBe(0);
});

test("an upload without a declared length is refused, so its size is always bounded", async () => {
  const { extract, calls } = fakeExtractor();
  const server = createApp({ extract, effort: "low" }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    const status = await new Promise<number>((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/api/extract",
          headers: { ...CLIENT, "content-type": "multipart/form-data; boundary=x", "transfer-encoding": "chunked" },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.write("--x\r\n");
      req.end();
    });
    expect(status).toBe(411);
    expect(calls.count).toBe(0);
  } finally {
    server.close();
  }
});

test("a request without the app's header is refused before the model is called", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low" });
  const res = await request(app)
    .post("/api/extract")
    .attach("files", Buffer.from(await tinyJpeg()), { filename: "a.jpg", contentType: "image/jpeg" });
  expect(res.status).toBe(403);
  expect(calls.count).toBe(0);
});

test("a foreign Host is refused when the server is local-only (DNS rebinding)", async () => {
  const { extract, calls } = fakeExtractor();
  const app = createApp({ extract, effort: "low", allowedHosts: ["localhost", "127.0.0.1"] });
  const ok = await postJson(app, "/api/submit", good).set("Host", "127.0.0.1:3000");
  expect(ok.status).toBe(200);
  const res = await postJson(app, "/api/submit", good).set("Host", "evil.example");
  expect(res.status).toBe(403);
  expect(calls.count).toBe(0);
});

test("responses do not advertise the framework", async () => {
  const app = createApp({ extract: fakeExtractor().extract, effort: "low" });
  const res = await postJson(app, "/api/submit", good);
  expect(res.headers["x-powered-by"]).toBeUndefined();
});
