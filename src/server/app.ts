import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { ExtractionError } from "../extract/claude";
import { IngestError, MAX_UPLOAD_BYTES, type UploadedFile } from "../extract/ingest";
import { runExtraction, type ExtractDeps } from "../extract/pipeline";
import { validateFields } from "../extract/validate";

const MANUAL_FILL = "Δεν ήταν δυνατή η ανάγνωση του λογαριασμού· συμπληρώστε τη φόρμα χειροκίνητα.";
const BAD_FORM = "Μη έγκυρα δεδομένα φόρμας.";
const TOO_LARGE = "Το σύνολο των αρχείων πρέπει να είναι έως 40 MB.";
/** Multipart headers and boundaries on top of the files themselves. */
const MULTIPART_OVERHEAD = 1024 * 1024;

const FormBody = z.object({
  fullName: z.string(),
  address: z.string(),
  postalCode: z.string(),
  city: z.string(),
  supplyNumber: z.string(),
});

export function createApp(deps: ExtractDeps) {
  const app = new Hono();

  // Stop reading an oversized upload before it is buffered, not after.
  const uploadLimit = bodyLimit({
    maxSize: MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD,
    onError: (c) => c.json({ error: TOO_LARGE }, 413),
  });

  app.post("/api/extract", uploadLimit, async (c) => {
    let files: UploadedFile[];
    try {
      const body = await c.req.parseBody({ all: true });
      const entries = [body["files"]].flat().filter((f): f is File => f instanceof File);
      files = await Promise.all(entries.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    } catch {
      files = [];
    }

    try {
      return c.json(await runExtraction(files, deps));
    } catch (e) {
      if (e instanceof IngestError) return c.json({ error: e.message }, e.status);
      if (e instanceof ExtractionError) {
        console.error(`extraction failed (${e.reason}): ${e.message}`);
        return c.json({ error: MANUAL_FILL, reason: e.reason }, 502);
      }
      throw e;
    }
  });

  app.post("/api/submit", bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ ok: false, error: BAD_FORM }, 413) }), async (c) => {
    const parsed = FormBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ ok: false, error: BAD_FORM }, 400);
    const { fields, warnings, errors } = validateFields(parsed.data);
    if (Object.keys(errors).length > 0) return c.json({ ok: false, errors, warnings }, 422);
    return c.json({ ok: true, record: fields, warnings });
  });

  return app;
}
