import * as mupdf from "mupdf";

export class PdfReadError extends Error {
  constructor(readonly kind: "corrupt" | "password") {
    super(kind === "password" ? "PDF is password-protected" : "PDF cannot be read");
  }
}

/**
 * Render the first `maxPages` pages of a PDF to PNG.
 *
 * Both bounds are applied BEFORE rendering: pages past `maxPages` are never
 * loaded, and each page's scale is computed from its bounds so the rendered long
 * edge is exactly `longEdge`. A sender cannot make the server allocate more than
 * maxPages × longEdge² pixels, however many or however large the pages are.
 */
export async function rasterizePdf(
  bytes: Uint8Array,
  opts: { maxPages: number; longEdge: number },
): Promise<{ pngs: Uint8Array[]; totalPages: number }> {
  let doc: mupdf.Document;
  let totalPages: number;
  try {
    doc = mupdf.Document.openDocument(bytes, "application/pdf");
    if (doc.needsPassword()) throw new PdfReadError("password");
    totalPages = doc.countPages();
  } catch (e) {
    if (e instanceof PdfReadError) throw e;
    throw new PdfReadError("corrupt");
  }
  if (totalPages < 1) throw new PdfReadError("corrupt");

  const pngs: Uint8Array[] = [];
  try {
    for (let i = 0; i < Math.min(totalPages, opts.maxPages); i++) {
      const page = doc.loadPage(i);
      const [x0, y0, x1, y1] = page.getBounds();
      const scale = opts.longEdge / Math.max(x1 - x0, y1 - y0);
      const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
      pngs.push(pixmap.asPNG());
    }
  } catch {
    throw new PdfReadError("corrupt");
  }
  return { pngs, totalPages };
}
