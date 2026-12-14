/**
 * The sample bills are clean PDFs. Real uploads are phone photos, so this makes
 * photo-like copies of every page: tilted with uneven light, blurry, low
 * resolution, and sideways pixels with an EXIF rotation flag. The parameters are
 * fixed, so the output is the same on every run.
 *
 *   npm run variants   → samples/variants/<bill>/<variant>/page-N.jpg
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import sharp from "sharp";
import { rasterizePdf } from "../src/extract/rasterize";

const SAMPLES = "samples";
const OUT = join(SAMPLES, "variants");
const WHITE = { r: 255, g: 255, b: 255 };

/** A left-to-right shadow, as when one side of the page is away from the light. */
function shadow(width: number, height: number): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#9a9a9a"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
    </svg>`,
  );
}

export const VARIANTS: Record<string, (page: Buffer) => Promise<Buffer>> = {
  async phone(page) {
    const tilted = await sharp(page)
      .rotate(2.5, { background: WHITE })
      .affine([1, 0.04, 0, 1], { background: WHITE })
      .png()
      .toBuffer();
    const { width, height } = await sharp(tilted).metadata();
    return sharp(tilted)
      .composite([{ input: shadow(width!, height!), blend: "multiply" }])
      .jpeg({ quality: 70 })
      .toBuffer();
  },
  blurry: (page) => sharp(page).blur(1.4).jpeg({ quality: 40 }).toBuffer(),
  lowres: (page) => sharp(page).resize({ width: 1000, height: 1000, fit: "inside" }).jpeg({ quality: 75 }).toBuffer(),
  // Pixels stored sideways; orientation 6 tells viewers to turn them upright.
  exif: (page) => sharp(page).rotate(-90).jpeg({ quality: 85 }).withMetadata({ orientation: 6 }).toBuffer(),
};

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  const pdfs = readdirSync(SAMPLES).filter((f) => f.endsWith(".pdf"));
  for (const pdf of pdfs) {
    const bill = basename(pdf, ".pdf");
    const { pngs } = await rasterizePdf(readFileSync(join(SAMPLES, pdf)), { maxPages: 4, longEdge: 2400 });
    for (const [name, make] of Object.entries(VARIANTS)) {
      const dir = join(OUT, bill, name);
      mkdirSync(dir, { recursive: true });
      for (const [i, png] of pngs.entries()) writeFileSync(join(dir, `page-${i + 1}.jpg`), await make(Buffer.from(png)));
    }
    console.log(`${bill}: ${pngs.length} pages × ${Object.keys(VARIANTS).length} variants`);
  }
}

await main();
