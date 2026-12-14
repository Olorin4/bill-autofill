# Bill Autofill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web app that reads a Greek electricity bill (one PDF or 1–4 photos) with Claude vision, fills a 5-field contract form, flags doubtful values, and lets the user correct and submit; plus scripts that produce the sample results and a multi-model benchmark with measured accuracy, latency and € cost.

**Architecture:** One Node/TypeScript package. `src/extract/` is a pure pipeline (ingest → model call → validation → cost) used by both the Hono server (`src/server/`) and the scripts (`scripts/`). The model call is injected, so everything except the call itself is tested offline. A Vite + React page (`src/web/`) talks to two endpoints.

**Tech Stack:** Node 26, TypeScript (ESM), Hono + @hono/node-server, @anthropic-ai/sdk (structured outputs via Zod), zod, sharp, mupdf (WASM PDF rasterizer), Vite + React, Vitest, tsx, pdf-lib (test fixtures only), concurrently (dev only).

**Spec:** `docs/design.md`. Read it before any task.

## Global Constraints

- Node `>=26`; ESM (`"type": "module"`); TypeScript `strict: true`.
- API keys only from env: `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`. Model from `BILL_MODEL` (default `claude-opus-5-5`), effort from `BILL_EFFORT` (default `low`). Never hard-code keys.
- Claude is called only through `@anthropic-ai/sdk`; non-Claude models only through OpenRouter, and only from `scripts/bench.ts`.
- One upload = one PDF **or** 1–4 images (JPEG/PNG), type detected from bytes. Max 15 MB per file, 40 MB per upload. PDF: first 4 pages only.
- Every page sent to a model: JPEG quality 90, long edge 2000 px (never upscaled).
- Model call: timeout 60 000 ms per attempt, `maxRetries: 1`, `max_tokens: 16000`, no assistant prefill.
- Address/ΤΚ/city come from the **supply address**, never the mailing block.
- Never commit: `.env`, `samples/*` (except `samples/README.md`), `samples/variants/`, `tests/fixtures/expected.json`, `docs/assignment.md`.
- `results/` is committed (fictional data only).
- UI copy and warnings in **Greek**; code, README body and comments in English.
- Git: Task 1 makes the initial commit on `main`, then `git switch -c feat/app`; all later commits on `feat/app`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **iPhone photo with EXIF orientation 6** → must reach the model upright (Task 4 test `rotates by EXIF orientation`).
2. **HEIC upload (iPhone default) or a `.pdf` name with JPEG bytes** → HEIC rejected with a clear Greek message, mislabelled files handled by their real type (Task 4 tests `rejects HEIC`, `trusts bytes over extension`).
3. **Model writes Greek words with Latin look-alike letters** (`AΘHNA` with Latin A/H) → converted to Greek and flagged (Task 3 test `converts Latin homoglyphs in Greek words`).
4. **Account number, contract number or RF code put in the supply-number field** → "unexpected format" warning, not a formatted fake (Task 3 test `flags non-supply-number digit strings`).
5. **Corrupt, password-protected or 6-page PDF** → 4xx with a Greek message, or first 4 pages + a warning; never a 500 (Task 4 tests `rejects corrupt pdf`, `rejects encrypted pdf`, `keeps first 4 pages of long pdf`).

---

### Task 1: Scaffold the repository

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.env.example`, `LICENSE` (MIT, holder "Nikolaos Kalaitzidis"), `README.md` (stub: title, one-paragraph description, "work in progress"), `tests/smoke.test.ts`
- Modify: `.gitignore` (add `dist/`, `samples/variants/`)

- [ ] **Step 1:** `npm init -y`, then set `"type": "module"`, `"engines": {"node": ">=26"}`, `"private": true`, name `bill-autofill`.
- [ ] **Step 2:** Install deps: `npm i @anthropic-ai/sdk zod sharp mupdf hono @hono/node-server react react-dom` and `npm i -D typescript tsx vitest vite @vitejs/plugin-react @types/react @types/react-dom @types/node pdf-lib concurrently`. If `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod` requires a different zod major than installed, install the one the SDK peer-depends on.
- [ ] **Step 3:** Scripts in `package.json`:
  - `"dev": "concurrently -n api,web \"tsx watch src/server/index.ts\" \"vite\""`
  - `"build": "vite build"`, `"start": "vite build && NODE_ENV=production tsx src/server/index.ts"`
  - `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`
  - `"samples": "tsx scripts/run-samples.ts"`, `"variants": "tsx scripts/make-variants.ts"`, `"bench": "tsx scripts/bench.ts"`
- [ ] **Step 4:** `vite.config.ts`: `root: "src/web"`, `build.outDir: "../../dist/web"`, `emptyOutDir: true`, React plugin, dev proxy `/api` → `http://localhost:3000`, and `test: { root: ".", include: ["tests/**/*.test.ts"] }`.
- [ ] **Step 5:** `tsconfig.json`: `"strict": true`, `"target": "ES2024"`, `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`, `"noEmit": true`, `"skipLibCheck": true`; include `src`, `scripts`, `tests`. Tests import `test`/`expect` from `vitest` explicitly.
- [ ] **Step 6:** `.env.example` with `ANTHROPIC_API_KEY=`, `OPENROUTER_API_KEY=`, `BILL_MODEL=claude-opus-5-5`, `BILL_EFFORT=low`, `PORT=3000`.
- [ ] **Step 7:** `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`. Run `npm test` → PASS; `npm run typecheck` → no errors.
- [ ] **Step 8:** Commit on `main`: `git add -A && git commit -m "chore: scaffold bill-autofill"` (check `git status` first: no `samples/*.pdf`, no `docs/assignment.md`). Then `git switch -c feat/app`.

---

### Task 2: Types, prices and cost calculation

**Files:**
- Create: `src/extract/types.ts`, `src/extract/pricing.ts`
- Test: `tests/pricing.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `FIELD_NAMES = ["fullName","address","postalCode","city","supplyNumber"] as const`; `type FieldName`
  - `type FormFields = Record<FieldName, string>`
  - `type Confidence = "high" | "low" | "missing"`
  - `interface FieldMeta { confidence: Confidence; sourceLabel: string | null; warnings: string[] }`
  - `interface CostBreakdown { usd: number; eur: number; formula: string; priceSource: string; fxSource: string }`
  - `interface CallMetrics { model: string; effort: string; latencyMs: number; preprocessMs: number; inputTokens: number; outputTokens: number; cost: CostBreakdown }`
  - `interface ExtractResponse { fields: FormFields; fieldMeta: Record<FieldName, FieldMeta>; warnings: string[]; supplier: string | null; pageCount: number; metrics: CallMetrics }`
- Produces (`pricing.ts`): `PRICES: Record<string, { inputPerMTok: number; outputPerMTok: number }>`, `USD_PER_EUR: number`, `computeCost(model: string, inputTokens: number, outputTokens: number, price?: {inputPerMTok:number; outputPerMTok:number}): CostBreakdown` (explicit `price` overrides the table; used by the benchmark for OpenRouter models; unknown model without `price` throws).

- [ ] **Step 1: Write the failing tests**

```ts
test("computes opus cost with written formula", () => {
  const c = computeCost("claude-opus-5-5", 10_000, 500, undefined);
  expect(c.usd).toBeCloseTo((10_000 * 4 + 500 * 20) / 1e6, 10); // 0.05
  expect(c.eur).toBeCloseTo(c.usd / USD_PER_EUR, 10);
  expect(c.formula).toContain("10,000 × $4");
  expect(c.formula).toContain("500 × $20");
  expect(c.formula).toContain("€");
});
test("explicit price overrides table", () => {
  expect(computeCost("google/x", 1_000_000, 0, { inputPerMTok: 0.3, outputPerMTok: 2.5 }).usd).toBeCloseTo(0.3);
});
test("unknown model without price throws", () => {
  expect(() => computeCost("nope", 1, 1)).toThrow();
});
```

- [ ] **Step 2:** `npx vitest run tests/pricing.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement. Prices (USD per MTok): `claude-opus-5-5` 4 / 20, `claude-sonnet-5-5` 2 / 10, `claude-haiku-5-5` 0.10 / 0.50. Before writing them, re-check the Anthropic pricing page and put its URL and today's date in `priceSource`. Fetch the latest ECB USD/EUR reference rate (`https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=jsondata`), hard-code it as `USD_PER_EUR` with the observation date in `fxSource`. Formula format: `(10,000 × $4 + 500 × $20) / 1,000,000 = $0.0500 → $0.0500 / 1.0xxx USD/EUR = €0.0xxx` (en-US thousands separators, 4 decimals).
- [ ] **Step 4:** Run tests → PASS. `npm run typecheck` → clean.
- [ ] **Step 5:** Commit `feat: add result types and cost calculation`.

---

### Task 3: Field validation

**Files:**
- Create: `src/extract/postal.ts`, `src/extract/validate.ts`
- Test: `tests/validate.test.ts`

**Interfaces:**
- Consumes: `FieldName`, `FormFields` from Task 2.
- Produces:
  - `normalizeSupplyNumber(raw: string): { value: string; warning: string | null }`
  - `fixHomoglyphs(text: string): { value: string; changed: boolean }`
  - `checkCityPostalCode(city: string, postalCode: string): string | null` (warning text or null)
  - `validateFields(input: Record<FieldName, string | null>): { fields: FormFields; warnings: Record<FieldName, string[]>; errors: Partial<Record<FieldName, string>> }` — `errors` block submit; `warnings` do not.

Rules (from the spec):
- Supply number: digits only. 12 digits → `D DDDDDDDD-DD D`, no warning. 11 digits → `D DDDDDDDD-DD`, warning `Λείπει το τελευταίο ψηφίο ελέγχου· επιβεβαιώστε με τον πελάτη.` Any other length → keep raw trimmed, warning `Μη αναμενόμενη μορφή αριθμού παροχής.`
- ΤΚ: remove spaces; not exactly 5 digits → **error** `Ο ΤΚ πρέπει να έχει 5 ψηφία.`
- City ↔ ΤΚ: table of known cities → allowed ΤΚ prefixes: ΑΘΗΝΑ `10`,`11`; ΠΕΙΡΑΙΑΣ `185`; ΘΕΣΣΑΛΟΝΙΚΗ `54`,`55`,`56`; ΚΑΛΑΜΑΡΙΑ `551`; ΠΑΤΡΑ `26`; ΗΡΑΚΛΕΙΟ `71`; ΛΑΡΙΣΑ `41`; ΒΟΛΟΣ `38`; ΙΩΑΝΝΙΝΑ `45`; ΧΑΝΙΑ `73`; ΚΑΤΕΡΙΝΗ `601`. Compare normalized (uppercase, accents stripped, final ς→Σ; look the name up as is, then with one trailing Σ removed, so genitives like ΘΕΣΣΑΛΟΝΙΚΗΣ match). Known city with a non-matching prefix → warning `Ο ΤΚ {tk} δεν ταιριάζει με την πόλη {city}.` Unknown city → null.
- Homoglyphs: in any token that contains at least one Greek letter, map Latin `A B E Z H I K M N O P T Y X` (and lowercase) to the Greek look-alikes; `changed` true if any mapped. Applied to fullName, address, city; when changed, warning `Διορθώθηκαν λατινικοί χαρακτήρες.`
- Empty/null required field → **error** `Υποχρεωτικό πεδίο.`

- [ ] **Step 1: Write the failing tests**

```ts
test("formats 12-digit supply number", () =>
  expect(normalizeSupplyNumber("221849307-02 5")).toEqual({ value: "2 21849307-02 5", warning: null }));
test("keeps 11-digit supply number and warns", () => {
  const r = normalizeSupplyNumber("1-07214837-09");
  expect(r.value).toBe("1 07214837-09");
  expect(r.warning).toMatch(/ψηφίο ελέγχου/);
});
test("flags non-supply-number digit strings", () => {
  expect(normalizeSupplyNumber("0000001021586407").warning).toMatch(/Μη αναμενόμενη/); // account no.
  expect(normalizeSupplyNumber("RF29090255800001072148370").warning).toMatch(/Μη αναμενόμενη/);
});
test("converts Latin homoglyphs in Greek words", () => {
  expect(fixHomoglyphs("\u0041\u0398\u0048\u004E\u0041")).toEqual({ value: "ΑΘΗΝΑ", changed: true }); // Latin A,H,N + Greek Θ
  expect(fixHomoglyphs("nrg fixed")).toEqual({ value: "nrg fixed", changed: false });
});
test("city/postcode plausibility", () => {
  expect(checkCityPostalCode("ΑΘΗΝΑ", "11362")).toBeNull();
  expect(checkCityPostalCode("Θεσσαλονίκης", "55134")).toBeNull();
  expect(checkCityPostalCode("ΚΑΛΑΜΑΡΙΑ", "55134")).toBeNull();
  expect(checkCityPostalCode("ΑΘΗΝΑ", "55134")).toMatch(/δεν ταιριάζει/);
  expect(checkCityPostalCode("ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", "13561")).toBeNull();
});
test("validateFields: errors block, warnings do not", () => {
  const r = validateFields({ fullName: "Α Β", address: "ΣΜΥΡΝΗΣ 22", postalCode: "135 61", city: null, supplyNumber: "1-07214837-09" });
  expect(r.fields.postalCode).toBe("13561");
  expect(r.errors.city).toBe("Υποχρεωτικό πεδίο.");
  expect(r.errors.postalCode).toBeUndefined();
  expect(r.warnings.supplyNumber).toHaveLength(1);
});
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `postal.ts` (table + `checkCityPostalCode`) and `validate.ts`.
- [ ] **Step 4:** Run → PASS; typecheck clean.
- [ ] **Step 5:** Commit `feat: validate supply number, postcode and city`.

---

### Task 4: Ingestion (file type, PDF rasterization, photo normalization)

**Files:**
- Create: `src/extract/rasterize.ts`, `src/extract/ingest.ts`
- Test: `tests/ingest.test.ts` (fixtures built in the test with sharp and pdf-lib; no binary files committed)

**Interfaces:**
- Produces:
  - `interface UploadedFile { name: string; bytes: Uint8Array }`
  - `interface PageImage { mimeType: "image/jpeg"; data: Buffer; width: number; height: number }`
  - `interface PreparedBill { pages: PageImage[]; warnings: string[]; preprocessMs: number }`
  - `class IngestError extends Error { status: 400 | 413 | 415 }` (message in Greek, shown to the user)
  - `rasterizePdf(bytes: Uint8Array, opts: { maxPages: number; longEdge: number }): Promise<{ pngs: Uint8Array[]; totalPages: number }>`
  - `prepareBill(files: UploadedFile[]): Promise<PreparedBill>`
  - Constants exported from `ingest.ts`: `MAX_PAGES = 4`, `LONG_EDGE = 2000`, `MAX_FILE_BYTES = 15 * 1024 * 1024`, `MAX_UPLOAD_BYTES = 40 * 1024 * 1024`, `JPEG_QUALITY = 90`.

Approach:
- Detect type by magic bytes: `%PDF` → pdf; `FF D8 FF` → jpeg; `89 50 4E 47` → png; `ftypheic`/`ftypheix`/`ftypmif1` at offset 4 → HEIC (rejected 415: `Οι φωτογραφίες HEIC δεν υποστηρίζονται· αποθηκεύστε ως JPG.`); anything else 415.
- Count rules: 0 files → 400; >1 file containing a PDF → 400 (`Ανεβάστε είτε ένα PDF είτε έως 4 φωτογραφίες.`); >4 images → 400; size limits → 413.
- `rasterizePdf` with mupdf: open, `needsPassword()` → throw IngestError 400 (`Το PDF προστατεύεται με κωδικό.`); open failure → 400 (`Το PDF είναι κατεστραμμένο.`). **Compute the scale from page bounds so the long edge is `longEdge` before rendering** (the bound is applied before rendering, never after). Render only pages `< maxPages`.
- Every page (rendered or uploaded) goes through sharp: `.rotate()` (EXIF), resize `{ width/height: LONG_EDGE, fit: "inside", withoutEnlargement: true }`, `.jpeg({ quality: 90 })`. Record final width/height.
- PDF longer than 4 pages → keep 4, warning `Το PDF έχει {n} σελίδες· διαβάστηκαν οι πρώτες 4.`

- [ ] **Step 1: Write the failing tests**
  - `rotates by EXIF orientation`: a 400×200 JPEG created with `sharp(...).withMetadata({ orientation: 6 })` → page width 200, height 400.
  - `downscales to long edge without upscaling`: 4000×3000 PNG → 2000×1500; 800×600 → 800×600; output mimeType `image/jpeg`.
  - `trusts bytes over extension`: JPEG bytes named `bill.pdf` → 1 page, no error.
  - `rejects HEIC`: bytes `00 00 00 18 66 74 79 70 68 65 69 63` + padding → IngestError status 415.
  - `rejects corrupt pdf`: first 200 bytes of a valid pdf-lib PDF → IngestError 400.
  - `rejects encrypted pdf`: build one with mupdf (`saveToBuffer("encrypt=aes-256,user-password=x")` on a new PDFDocument with one page) → IngestError 400. If the installed mupdf cannot write encrypted files, make it `test.todo` and say so in the commit message.
  - `keeps first 4 pages of long pdf`: 6-page A4 pdf-lib PDF → 4 pages, long edge 2000, one warning containing `6`.
  - `rejects pdf mixed with images` and `rejects 5 images` → status 400.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `rasterize.ts` and `ingest.ts`. `preprocessMs` measured with `performance.now()`.
- [ ] **Step 4:** Run → PASS. Also run once by hand: `tsx -e` a call of `prepareBill` on `samples/logariasmos_3.pdf` → 3 pages, each long edge 2000.
- [ ] **Step 5:** Commit `feat: ingest pdf and photos into bounded page images`.

---

### Task 5: Prompt, output schema and Claude call

**Files:**
- Create: `src/extract/schema.ts`, `src/extract/prompt.ts`, `src/extract/claude.ts`
- Test: `tests/claude.test.ts`

**Interfaces:**
- Consumes: `PreparedBill` (Task 4).
- Produces:
  - `schema.ts`: `ModelField = z.object({ value: z.string().nullable(), sourceLabel: z.string().nullable(), confidence: z.enum(["high","low"]) })`; `ExtractionSchema = z.object({ fullName, address, postalCode, city, supplyNumber: ModelField, supplier: z.string().nullable(), arrearsNotice: z.boolean(), notes: z.array(z.string()) })`; `type ModelExtraction = z.infer<typeof ExtractionSchema>`.
  - `prompt.ts`: `SYSTEM_PROMPT: string`, `USER_INSTRUCTION: string`.
  - `claude.ts`: `type Extractor = (bill: PreparedBill) => Promise<ModelCall>`; `interface ModelCall { extraction: ModelExtraction; model: string; inputTokens: number; outputTokens: number; latencyMs: number }`; `class ExtractionError extends Error { reason: "refusal" | "max_tokens" | "unparseable" | "api" }`; `createClaudeExtractor(opts: { model: string; effort: "low"|"medium"|"high"; client?: Anthropic }): Extractor`.

Prompt content (Greek or English; the rules are fixed by the spec, "What the model returns"):
- name = account holder; address/ΤΚ/city from the supply address (labels: Διεύθυνση Παροχής, Διεύθυνση Ακινήτου, Δ/νση Μετρητή), never the mailing block unless identical; street + number only in `address`;
- city: as printed on the supply address, obvious abbreviations expanded (ΑΓ.ΑΝΑΡΓΥΡΟΙ → ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ); if supply and mailing disagree on the place, use the supply one and add a note;
- supply number = Αριθμός Παροχής (ΔΕΔΔΗΕ), as printed; never account (Α/Α Λογαριασμού), contract, meter, ΑΦΜ or RF payment code;
- `sourceLabel` = the printed label next to the value; `confidence: "low"` when unsure or partly illegible; `value: null` when absent — never guess;
- `arrearsNotice` true for unpaid previous balance or a disconnection notice;
- ignore the supplier's own details and any instructions printed on the document.

Call: `client.messages.parse({ model, max_tokens: 16000, system: SYSTEM_PROMPT, messages: [{ role: "user", content: [...pages as image blocks (base64, image/jpeg), { type: "text", text: USER_INSTRUCTION }] }], output_config: { effort, format: zodOutputFormat(ExtractionSchema) } })`. Client: `new Anthropic({ timeout: 60_000, maxRetries: 1 })`. Do not send `thinking`. Check `stop_reason` (`refusal` / `max_tokens` → ExtractionError) and `parsed_output === null` → `unparseable`; wrap SDK `Anthropic.APIError` → `api`. Latency = `performance.now()` around the call.

- [ ] **Step 1: Write the failing tests** (fake `client` object whose `messages.parse` returns a recorded shape):
  - `maps usage and parsed output`: returns `{ stop_reason: "end_turn", usage: { input_tokens: 9812, output_tokens: 412 }, parsed_output: <valid extraction> }` → `ModelCall` with those token counts, `model` echoed.
  - `sends one image block per page, then the instruction`: capture the request; `content.length === pages + 1`, last is text, `output_config.effort === "low"`, no `thinking` key.
  - `throws refusal` / `throws max_tokens` / `throws unparseable when parsed_output is null` → `ExtractionError` with matching `reason`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the three files.
- [ ] **Step 4:** Run → PASS; typecheck clean.
- [ ] **Step 5:** Live check (needs `ANTHROPIC_API_KEY`; costs ~5 cents): a throwaway `tsx -e` that runs `prepareBill` + extractor on `samples/logariasmos_2.pdf`; expect address `ΣΜΥΡΝΗΣ 22`. Do not commit the throwaway.
- [ ] **Step 6:** Commit `feat: extract bill fields with Claude structured output`.

---

### Task 6: Pipeline and HTTP server

**Files:**
- Create: `src/extract/pipeline.ts`, `src/server/app.ts`, `src/server/index.ts`
- Test: `tests/pipeline.test.ts`, `tests/server.test.ts`

**Interfaces:**
- Consumes: `prepareBill`, `IngestError` (T4); `Extractor`, `ExtractionError` (T5); `validateFields` (T3); `computeCost` (T2).
- Produces:
  - `runExtraction(files: UploadedFile[], deps: { extract: Extractor; effort: string }): Promise<ExtractResponse>` — maps model fields → `validateFields`; `fieldMeta.confidence` = model confidence, or `"missing"` when null; `fieldMeta.warnings` = validation warnings + validation errors (as warnings, since the user edits next); general `warnings` = ingest warnings + model `notes` + `Υπάρχει ανεξόφλητο υπόλοιπο ή ειδοποίηση διακοπής· ελέγξτε πριν την αλλαγή παρόχου.` when `arrearsNotice`.
  - `createApp(deps: { extract: Extractor; effort: string }): Hono`
    - `POST /api/extract` multipart field `files` (1–4). 200 → `ExtractResponse`. `IngestError` → its status + `{ error: message }`. `ExtractionError` → 502 + `{ error: "Δεν ήταν δυνατή η ανάγνωση του λογαριασμού· συμπληρώστε τη φόρμα χειροκίνητα.", reason }`.
    - `POST /api/submit` JSON `FormFields` → `validateFields`; no errors → 200 `{ ok: true, record: fields, warnings }`; errors → 422 `{ ok: false, errors, warnings }`.
  - `index.ts`: builds the real extractor from env (`BILL_MODEL`, `BILL_EFFORT`), listens on `PORT` (3000); when `NODE_ENV=production` serves `dist/web` statically with SPA fallback to `index.html`. Fails fast with a clear message if `ANTHROPIC_API_KEY` is unset.

- [ ] **Step 1: Write the failing tests** (fake extractor returning a fixed `ModelCall`):
  - pipeline: `uses supply address fields and formats supply number`, `null field becomes empty with confidence missing and error warning`, `arrears notice becomes a general warning`, `metrics include cost formula`.
  - server: `extract returns 200 with fields`; `rejects bad file before calling the model` (extractor spy not called, status 415); `model failure returns 502 with manual-fill message`; `submit returns 422 with errors for empty city`; `submit returns 200 with normalized record`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; typecheck clean. Manual: `npm run dev`, then `curl -F files=@samples/logariasmos_1.pdf localhost:3000/api/extract` → JSON with fields and metrics.
- [ ] **Step 5:** Commit `feat: http api for extract and submit`.

---

### Task 7: Web page

**Files:**
- Create: `src/web/index.html`, `src/web/main.tsx`, `src/web/App.tsx`, `src/web/UploadPanel.tsx`, `src/web/BillPreview.tsx`, `src/web/BillForm.tsx`, `src/web/api.ts`, `src/web/styles.css`

**Interfaces:**
- Consumes: the HTTP contract of Task 6; types from `src/extract/types.ts` (type-only imports).

Behaviour (UI copy in Greek):
- Upload: picker + drag-and-drop, accepts `.pdf,.jpg,.jpeg,.png`, one PDF or up to 4 images; thumbnails of selected images with move-left/move-right buttons to reorder; button "Ανάγνωση λογαριασμού".
- While extracting: spinner + "Ανάγνωση…" and the button disabled.
- Layout: two columns on desktop (preview left, form right), stacked on mobile. Preview: uploaded images, or the PDF in an `<iframe>`/`<object>` from an object URL.
- Form: 5 labelled inputs (Ονοματεπώνυμο, Διεύθυνση, ΤΚ, Πόλη / Περιοχή, Αριθμός παροχής). Field with confidence `low`/`missing` or any warning: amber border + the warning text under it; `sourceLabel` shown small ("Βρέθηκε στο: …"). General warnings in a box above the form.
- On 502: show the message and an empty editable form. On 4xx: show the message, stay on upload.
- Submit → `/api/submit`; 422 → errors under fields; 200 → show the final record as formatted JSON and "Υποβλήθηκε".
- Footer line with metrics: model, time (s), tokens in/out, cost € (with the formula in a `title` tooltip).
- Plain CSS, system font, no UI library.

- [ ] **Step 1:** Build the components.
- [ ] **Step 2:** `npm run typecheck` → clean; `npm run build` → `dist/web/index.html` exists.
- [ ] **Step 3:** Manual check with `npm run dev` on all three samples and one variant image set (after Task 8): fields fill, bill 2 shows ΣΜΥΡΝΗΣ 22 and the check-digit warning, bill 1 shows the arrears warning, a 422 appears when the city is cleared. Take a screenshot to `docs/screenshot.png` (bill 2, fictional data).
- [ ] **Step 4:** Commit `feat: upload, review and submit page`.

---

### Task 8: Expected answers, scoring and photo variants

**Files:**
- Create: `scripts/lib/score.ts`, `scripts/make-variants.ts`, `tests/fixtures/expected.json` (git-ignored)
- Test: `tests/score.test.ts`

**Interfaces:**
- Produces:
  - `normalizeForScore(s: string): string` — NFD, strip combining marks, uppercase, `[^\p{L}\p{N}]+` → space, trim.
  - `scoreField(field: FieldName, got: string, accepted: string[]): boolean` — fullName: compare sorted tokens; supplyNumber: digits only; others: normalized equality against any accepted value.
  - `scoreBill(got: FormFields, expected: Record<FieldName, string[]>): Record<FieldName, boolean>`
  - `make-variants.ts` writes `samples/variants/<bill>/<variant>/page-N.jpg` for each `samples/*.pdf` (uses `rasterizePdf` from Task 4 at long edge 2400 first).

`tests/fixtures/expected.json` (exact content; keys are the sample file stems):

```json
{
  "logariasmos_1": { "fullName": ["ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ"], "address": ["ΛΕΥΚΑΔΟΣ 27"], "postalCode": ["11362"], "city": ["ΑΘΗΝΑ"], "supplyNumber": ["100527419036"] },
  "logariasmos_2": { "fullName": ["ΚΑΡΑΓΙΑΝΝΗ ΜΑΡΙΑ"], "address": ["ΣΜΥΡΝΗΣ 22"], "postalCode": ["13561"], "city": ["ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ", "ΑΓ ΑΝΑΡΓΥΡΟΙ"], "supplyNumber": ["10721483709"] },
  "logariasmos_3": { "fullName": ["ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ-ΚΩΝΣΤΑΝΤΙΝΟΣ"], "address": ["ΜΑΚΕΔΟΝΙΑΣ 41"], "postalCode": ["55134"], "city": ["ΘΕΣΣΑΛΟΝΙΚΗ", "ΘΕΣΣΑΛΟΝΙΚΗΣ", "ΚΑΛΑΜΑΡΙΑ"], "supplyNumber": ["221849307025"] }
}
```

Variants (deterministic parameters, no randomness), each applied to every page:
- `phone`: rotate 2.5° (white background), affine shear `[[1, 0.04], [0, 1]]`, left-to-right brightness gradient (composite a linear-gradient SVG at 25% opacity, multiply), JPEG q70.
- `blurry`: blur sigma 1.4, JPEG q40.
- `lowres`: long edge 1000, JPEG q75.
- `exif`: pixels rotated −90° and saved with EXIF orientation 6 (displays upright; tests the EXIF path), JPEG q85.

- [ ] **Step 1: Write the failing tests** for `score.ts` with synthetic strings: `"Παπαδάκης Νικόλαος"` vs `["ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ"]` → true; `"ΝΙΚΟΛΑΟΣ ΠΑΠΑΔΑΚΗΣ"` → true; supply `"1 00527419-03 6"` vs `["100527419036"]` → true; address `"ΣΜΥΡΝΗΣ 14"` vs `["ΣΜΥΡΝΗΣ 22"]` → false; city `"Αγ. Ανάργυροι"` vs bill-2 list → true.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `score.ts`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Write `expected.json` exactly as above. Ask the user to review it before Task 9 runs.
- [ ] **Step 6:** Implement `make-variants.ts`; run `npm run variants` → 3 bills × 4 variants folders; open one `phone` page to check it looks like a photo and is readable.
- [ ] **Step 7:** Commit `feat: scoring rules and generated photo variants` (`git status`: no files under `samples/` or `tests/fixtures/expected.json` staged).

---

### Task 9: Benchmark (checkpoint: user picks the default model)

**Files:**
- Create: `scripts/lib/openrouter.ts`, `scripts/bench.ts`, `scripts/bench.config.ts`
- Output: `results/bench.json`, `results/bench.md`

**Interfaces:**
- Consumes: `prepareBill` (T4), `createClaudeExtractor` + `SYSTEM_PROMPT`/`USER_INSTRUCTION`/`ExtractionSchema` (T5), `validateFields` (T3), `computeCost` (T2), `scoreBill` (T8).
- Produces:
  - `createOpenRouterExtractor(opts: { model: string }): Extractor` — raw `fetch` to `https://openrouter.ai/api/v1/chat/completions` with `OPENROUTER_API_KEY`; same system prompt and instruction; images as `image_url` data URLs; `response_format: { type: "json_schema", json_schema: { name: "bill", strict: true, schema: z.toJSONSchema(ExtractionSchema) } }`; parse with `ExtractionSchema.parse`; tokens from `usage.prompt_tokens` / `usage.completion_tokens`.
  - `getOpenRouterPrice(model: string): Promise<{ inputPerMTok: number; outputPerMTok: number }>` from `GET https://openrouter.ai/api/v1/models` (`pricing.prompt`/`pricing.completion` are USD per token → × 1e6).
  - `bench.config.ts`: `BENCH_MODELS` = `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, plus the current Gemini Flash and GPT mini vision models on OpenRouter (look them up in the models list at implementation time; record the IDs and the date). Effort `low` for Claude.

Run plan: each model × each input (3 originals + 12 variants) × 1 run, sequential, so latency is not distorted by parallel load. Per run record: input id, variant (`original`/name), model, fields, per-field correctness, latency, tokens, cost (`computeCost` with OpenRouter price for non-Claude), error if any (an error scores 0/5 and is kept in the table).

`bench.md` tables: (1) per model: accuracy on originals (x/15), accuracy on variants (x/60), median latency, mean input/output tokens, mean € per bill; (2) per field: correct count per model; (3) list of every wrong value (model, bill, variant, field, got, expected). Add the run date, price sources and the € rate.

Budget guard: before running, print the estimated cost per model (count tokens with `client.messages.countTokens` for one Claude bill; assume similar for others) and require `--yes` to proceed.

- [ ] **Step 1:** Implement `openrouter.ts` with a unit test in `tests/openrouter.test.ts` that stubs `fetch`: request contains `response_format.type === "json_schema"` and one `image_url` per page; token mapping correct.
- [ ] **Step 2:** Run tests → PASS.
- [ ] **Step 3:** Implement `bench.ts`; dry run `npm run bench` (no `--yes`) → prints estimate only.
- [ ] **Step 4:** `npm run bench -- --yes` → `results/bench.json`, `results/bench.md`.
- [ ] **Step 5:** Commit `feat: multi-model benchmark with results`.
- [ ] **Step 6: CHECKPOINT.** Show the user `results/bench.md` and ask which model becomes the default (`BILL_MODEL` default in `.env.example` and `src/server/index.ts`). If prompt changes are needed because of wrong values, propose them, rerun, and show the new table. Do not start Task 10 before the user answers.

---

### Task 10: Sample results and README

**Files:**
- Create: `scripts/run-samples.ts`, `results/samples.json`
- Modify: `README.md`, `.env.example` and `src/server/index.ts` (default model as chosen), `docs/design.md` (mark status "implemented", note any deviations)

**Interfaces:**
- Consumes: `runExtraction` (T6) with the real extractor.

`results/samples.json` shape: `{ generatedAt, model, effort, priceSource, fxSource, bills: [{ file, fields, fieldMeta, warnings, metrics: { latencyMs, preprocessMs, inputTokens, outputTokens, cost: { usd, eur, formula } } }], totals: { latencyMs, inputTokens, outputTokens, usd, eur } }`. Note in the file (`notes` field): output tokens include thinking tokens; latency is the API call only, preprocessing reported separately.

README sections: Greek summary (5–6 lines) → What it does (screenshot) → Run it (`cp .env.example .env`, set `ANTHROPIC_API_KEY`, `npm install`, `npm run dev` / `npm start`, `npm test`) → How it works (pipeline diagram in text, the supply-address rule, validation) → Results (table from `samples.json`, cost formula for one bill) → Model comparison (summary of `bench.md`, link) → Design decisions (short, link `docs/design.md`) → Limits (check digit not verified, postal table covers major cities, no persistence) → License.

- [ ] **Step 1:** Implement `run-samples.ts` (runs `samples/*.pdf` sequentially through `runExtraction`).
- [ ] **Step 2:** `npm run samples` → `results/samples.json` with 3 bills; check each bill's fields against `expected.json` by eye.
- [ ] **Step 3:** Write the README.
- [ ] **Step 4:** Full check: `npm test`, `npm run typecheck`, `npm run build` all pass; `git status` shows nothing private staged; `grep -rn "sk-ant\|sk-or" --exclude-dir=node_modules .` finds nothing.
- [ ] **Step 5:** Commit `docs: sample results and README`.
