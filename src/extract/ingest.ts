import sharp from "sharp";
import { PdfReadError, rasterizePdf } from "./rasterize";

export const MAX_PAGES = 4;
export const LONG_EDGE = 2000;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
export const JPEG_QUALITY = 90;

export interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

export interface PageImage {
  mimeType: "image/jpeg";
  data: Buffer;
  width: number;
  height: number;
}

export interface PreparedBill {
  pages: PageImage[];
  warnings: string[];
  preprocessMs: number;
}

/** A problem with the upload itself. The message is shown to the user. */
export class IngestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

const MSG = {
  none: "Δεν επιλέχθηκε αρχείο.",
  mix: "Ανεβάστε είτε ένα PDF είτε έως 4 φωτογραφίες.",
  tooMany: "Ανεβάστε έως 4 φωτογραφίες ανά λογαριασμό.",
  fileSize: "Κάθε αρχείο πρέπει να είναι έως 15 MB.",
  uploadSize: "Το σύνολο των αρχείων πρέπει να είναι έως 40 MB.",
  heic: "Οι φωτογραφίες HEIC δεν υποστηρίζονται· αποθηκεύστε ως JPG.",
  type: "Υποστηρίζονται μόνο αρχεία PDF, JPG και PNG.",
  password: "Το PDF προστατεύεται με κωδικό.",
  corrupt: "Το PDF είναι κατεστραμμένο.",
  image: "Η εικόνα δεν μπορεί να διαβαστεί.",
  truncated: (n: number) => `Το PDF έχει ${n} σελίδες· διαβάστηκαν οι πρώτες ${MAX_PAGES}.`,
};

type Kind = "pdf" | "jpeg" | "png" | "heic" | "unknown";

/** File type from magic bytes; the file name is never trusted. */
function detectKind(b: Uint8Array): Kind {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === "%PDF") return "pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1", "hevc"].includes(ascii(8, 12))) return "heic";
  return "unknown";
}

/** EXIF-rotate, downscale to LONG_EDGE (never upscale), encode as JPEG. */
async function toPage(input: Uint8Array): Promise<PageImage> {
  try {
    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { mimeType: "image/jpeg", data, width: info.width, height: info.height };
  } catch {
    throw new IngestError(MSG.image, 400);
  }
}

/** Turn an upload (one PDF or 1–4 images) into bounded page images for the model. */
export async function prepareBill(files: UploadedFile[]): Promise<PreparedBill> {
  const started = performance.now();
  if (files.length === 0) throw new IngestError(MSG.none, 400);
  if (files.some((f) => f.bytes.length > MAX_FILE_BYTES)) throw new IngestError(MSG.fileSize, 413);
  if (files.reduce((n, f) => n + f.bytes.length, 0) > MAX_UPLOAD_BYTES) throw new IngestError(MSG.uploadSize, 413);

  const kinds = files.map((f) => detectKind(f.bytes));
  if (kinds.includes("heic")) throw new IngestError(MSG.heic, 415);
  if (kinds.includes("unknown")) throw new IngestError(MSG.type, 415);
  if (kinds.includes("pdf") && files.length > 1) throw new IngestError(MSG.mix, 400);
  if (files.length > MAX_PAGES) throw new IngestError(MSG.tooMany, 400);

  const warnings: string[] = [];
  let sources: Uint8Array[];
  if (kinds[0] === "pdf") {
    try {
      const { pngs, totalPages } = await rasterizePdf(files[0]!.bytes, { maxPages: MAX_PAGES, longEdge: LONG_EDGE });
      if (totalPages > MAX_PAGES) warnings.push(MSG.truncated(totalPages));
      sources = pngs;
    } catch (e) {
      if (e instanceof PdfReadError) throw new IngestError(e.kind === "password" ? MSG.password : MSG.corrupt, 400);
      throw e;
    }
  } else {
    sources = files.map((f) => f.bytes);
  }

  const pages: PageImage[] = [];
  for (const src of sources) pages.push(await toPage(src));
  return { pages, warnings, preprocessMs: Math.round(performance.now() - started) };
}
