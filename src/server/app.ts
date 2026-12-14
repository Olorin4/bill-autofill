import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { ExtractionError } from "../extract/claude";
import { IngestError, MAX_UPLOAD_BYTES, type UploadedFile } from "../extract/ingest";
import { runExtraction, type ExtractDeps } from "../extract/pipeline";
import { validateFields } from "../extract/validate";

const MANUAL_FILL = "Δεν ήταν δυνατή η ανάγνωση του λογαριασμού· συμπληρώστε τη φόρμα χειροκίνητα.";
const BAD_FORM = "Μη έγκυρα δεδομένα φόρμας.";
const FORBIDDEN = "Μη επιτρεπτό αίτημα.";
const NO_LENGTH = "Λείπει το μέγεθος του αιτήματος.";
const SERVER_ERROR = "Σφάλμα διακομιστή.";
/** Sent by the app's own page. A cross-site form cannot set it without a CORS preflight, which this server never approves. */
export const CLIENT_HEADER = "x-bill-autofill";
const TOO_LARGE = "Το σύνολο των αρχείων πρέπει να είναι έως 40 MB.";
/** Multipart headers and boundaries on top of the files themselves. */
const MULTIPART_OVERHEAD = 1024 * 1024;
const SUBMIT_LIMIT = "16kb";

const FormBody = z.object({
  fullName: z.string(),
  address: z.string(),
  postalCode: z.string(),
  city: z.string(),
  supplyNumber: z.string(),
});

export interface AppDeps extends ExtractDeps {
  /** Hostnames accepted in the Host header; undefined = any. Blocks DNS rebinding on a local-only server. */
  allowedHosts?: string[];
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable("x-powered-by");

  // Every API call spends the owner's key: refuse anything that isn't the app's own page.
  const ownPageOnly: RequestHandler = (req, res, next) => {
    if (req.get(CLIENT_HEADER) !== "1") return void res.status(403).json({ error: FORBIDDEN });
    if (deps.allowedHosts) {
      const hostname = (req.get("host") ?? "").replace(/:\d+$/, "");
      if (!deps.allowedHosts.includes(hostname)) return void res.status(403).json({ error: FORBIDDEN });
    }
    next();
  };
  app.use("/api", ownPageOnly);

  // Stop an oversized upload before reading it. A body without a declared length is refused,
  // and Node's parser never reads past the declared length, so the total is always bounded.
  const uploadLimit: RequestHandler = (req, res, next) => {
    const declared = req.get("content-length");
    if (declared === undefined) return void res.status(411).json({ error: NO_LENGTH });
    if (Number(declared) > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD) return void res.status(413).json({ error: TOO_LARGE });
    next();
  };
  const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, fields: 20 } }).any();
  const readFiles: RequestHandler = (req, res, next) =>
    // A malformed form is treated as "no files"; prepareBill then answers with its own message.
    multipart(req, res, (err?: unknown) => {
      if (err) req.files = [];
      next();
    });

  app.post("/api/extract", uploadLimit, readFiles, async (req, res) => {
    const uploads = Array.isArray(req.files) ? req.files : [];
    const files: UploadedFile[] = uploads
      .filter((f) => f.fieldname === "files")
      .map((f) => ({ name: f.originalname, bytes: new Uint8Array(f.buffer) }));

    try {
      res.json(await runExtraction(files, deps));
    } catch (e) {
      if (e instanceof IngestError) return void res.status(e.status).json({ error: e.message });
      if (e instanceof ExtractionError) {
        console.error(`extraction failed (${e.reason}): ${e.message}`);
        return void res.status(502).json({ error: MANUAL_FILL, reason: e.reason });
      }
      throw e;
    }
  });

  app.post("/api/submit", express.json({ limit: SUBMIT_LIMIT }), (req, res) => {
    const parsed = FormBody.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ ok: false, error: BAD_FORM });
    const { fields, warnings, errors } = validateFields(parsed.data);
    if (Object.keys(errors).length > 0) return void res.status(422).json({ ok: false, errors, warnings });
    res.json({ ok: true, record: fields, warnings });
  });

  // Body-parser errors (bad JSON, too large) and anything unexpected: JSON, never an HTML stack trace.
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const type = (err as { type?: string }).type;
    if (type === "entity.too.large") return void res.status(413).json({ ok: false, error: BAD_FORM });
    if (type === "entity.parse.failed") return void res.status(400).json({ ok: false, error: BAD_FORM });
    console.error(err);
    res.status(500).json({ error: SERVER_ERROR });
  };
  app.use("/api", onError);

  return app;
}
