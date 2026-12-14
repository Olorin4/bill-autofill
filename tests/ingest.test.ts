import * as mupdf from "mupdf";
import { PDFDocument as PdfLib } from "pdf-lib";
import sharp from "sharp";
import { expect, test } from "vitest";
import { IngestError, LONG_EDGE, prepareBill } from "../src/extract/ingest";

const A4: [number, number] = [595, 842];

async function makePdf(pages: number): Promise<Uint8Array> {
  const doc = await PdfLib.create();
  for (let i = 0; i < pages; i++) doc.addPage(A4).drawText(`page ${i + 1}`, { x: 50, y: 700, size: 24 });
  return doc.save();
}

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 220, b: 240 } } });

async function rejection(p: Promise<unknown>): Promise<IngestError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(IngestError);
  return err as IngestError;
}

test("rotates by EXIF orientation", async () => {
  const bytes = await solid(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const bill = await prepareBill([{ name: "photo.jpg", bytes }]);
  expect(bill.pages[0]).toMatchObject({ width: 200, height: 400 });
});

test("downscales to long edge without upscaling", async () => {
  const big = await prepareBill([{ name: "big.png", bytes: await solid(4000, 3000).png().toBuffer() }]);
  expect(big.pages[0]).toMatchObject({ width: LONG_EDGE, height: 1500, mimeType: "image/jpeg" });
  const small = await prepareBill([{ name: "small.png", bytes: await solid(800, 600).png().toBuffer() }]);
  expect(small.pages[0]).toMatchObject({ width: 800, height: 600 });
  // The page data really is a JPEG
  expect((await sharp(small.pages[0]!.data).metadata()).format).toBe("jpeg");
});

test("trusts bytes over extension", async () => {
  const bill = await prepareBill([{ name: "bill.pdf", bytes: await solid(300, 300).jpeg().toBuffer() }]);
  expect(bill.pages).toHaveLength(1);
});

test("rejects HEIC", async () => {
  const heic = new Uint8Array(64);
  heic.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  expect((await rejection(prepareBill([{ name: "IMG_1.heic", bytes: heic }]))).status).toBe(415);
});

test("rejects unknown file type", async () => {
  const txt = new TextEncoder().encode("hello world");
  expect((await rejection(prepareBill([{ name: "a.txt", bytes: txt }]))).status).toBe(415);
});

test("rejects corrupt pdf", async () => {
  const pdf = (await makePdf(1)).slice(0, 200);
  expect((await rejection(prepareBill([{ name: "bad.pdf", bytes: pdf }]))).status).toBe(400);
});

test("rejects encrypted pdf", async () => {
  const doc = new mupdf.PDFDocument();
  const page = doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), "");
  doc.insertPage(-1, page);
  const bytes = new Uint8Array(doc.saveToBuffer("encrypt=aes-256,user-password=x,owner-password=y").asUint8Array());
  const err = await rejection(prepareBill([{ name: "locked.pdf", bytes }]));
  expect(err.status).toBe(400);
  expect(err.message).toMatch(/κωδικό/);
});

test("keeps first 4 pages of long pdf", async () => {
  const bill = await prepareBill([{ name: "long.pdf", bytes: await makePdf(6) }]);
  expect(bill.pages).toHaveLength(4);
  expect(Math.max(bill.pages[0]!.width, bill.pages[0]!.height)).toBe(LONG_EDGE);
  expect(bill.warnings).toHaveLength(1);
  expect(bill.warnings[0]).toContain("6");
});

test("rejects pdf mixed with images", async () => {
  const files = [
    { name: "a.pdf", bytes: await makePdf(1) },
    { name: "b.jpg", bytes: await solid(100, 100).jpeg().toBuffer() },
  ];
  expect((await rejection(prepareBill(files))).status).toBe(400);
});

test("rejects 5 images", async () => {
  const jpg = await solid(100, 100).jpeg().toBuffer();
  const files = Array.from({ length: 5 }, (_, i) => ({ name: `${i}.jpg`, bytes: jpg }));
  expect((await rejection(prepareBill(files))).status).toBe(400);
});

test("rejects empty upload", async () => {
  expect((await rejection(prepareBill([]))).status).toBe(400);
});

test("rejects oversized file", async () => {
  const huge = new Uint8Array(15 * 1024 * 1024 + 1);
  huge.set([0xff, 0xd8, 0xff]);
  expect((await rejection(prepareBill([{ name: "huge.jpg", bytes: huge }]))).status).toBe(413);
});
