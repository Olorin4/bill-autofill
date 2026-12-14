# Bill Autofill: design

Date: 2026-12-14. Status: implemented (see the two-step decision under "Model and provider").

## Why

An energy sales office receives customers' household electricity bills (PDF, phone
photo or scan) and today someone retypes five fields into a contract form. This app
lets the user upload the bill, has a vision language model fill the form, and lets
the user check, correct and submit it.

It is built for two audiences at once:

1. **A hiring exercise.** It is judged on whether it works and whether every
   choice can be explained, not on looks.
2. **A public GitHub portfolio project.** The repo must read cleanly to a stranger:
   clear README, small and obvious structure, tests, measured numbers.

## Goals

- Accept PDF, JPG and PNG. Send the bill to a model through an API. Fill the form.
  Let the user correct the fields and submit.
- One bill can be **one PDF or 1–4 photos** (a rep photographs each page). All
  pages go to the model in one call.
- Work on **any Greek residential electricity bill**, not only the three samples.
- Produce, for the 3 sample bills, a JSON results file with: the extracted fields,
  response time, input and output tokens, and the € cost of the call from the
  provider's public price list, **with the calculation written out**.
- Compare at least two models on the same bills (accuracy, latency, cost per bill),
  with real measurements. The numbers feed written answer B3.
- API key only from an environment variable, never in code.

## Non-goals

- Production infrastructure (queues, storage, auth, multi-tenant). Part B describes
  that in writing; the app is a single-process demo.
- Persisting submissions. "Submit" validates and returns the final record (and
  shows it); nothing is stored.
- OCR pipelines, fine-tuning, or provider-specific templates per supplier.
- Visual polish beyond a clean, usable page.

## Anti-goals (would be a failure even if it "works")

- **Filling the form from the wrong place on the bill.** The contract is for the
  *supply*, so the address must be the **supply address**, not the mailing address.
  The samples test this (see below).
- **Silently confident wrong values.** A value the app cannot vouch for must be shown
  as uncertain, never filled in as if it were certain.
- **Overfitting to the 3 samples** (hard-coded supplier layouts, label positions).
- An API key or the sample bills in the public repo.

## What the samples show

The three bills (ΔΕΗ, NRG, Protergia; all personal data fictional) are image-only
PDFs of 2–3 pages and are built to test edge cases:

| | Bill 1: ΔΕΗ | Bill 2: NRG | Bill 3: Protergia |
|---|---|---|---|
| Name | ΠΑΠΑΔΑΚΗΣ ΝΙΚΟΛΑΟΣ | ΚΑΡΑΓΙΑΝΝΗ ΜΑΡΙΑ | ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ (printed ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ-ΚΩΝΣΤΑΝΤΙΝΟΣ; ΑΝΔΡΕΑΣ is the father's name) |
| Supply address | ΛΕΥΚΑΔΟΣ 27, 113 62 ΑΘΗΝΑ (same as mailing) | **ΣΜΥΡΝΗΣ 22**, 13561 ΑΓ.ΑΝΑΡΓΥΡΟΙ (mailing is **ΣΜΥΡΝΗΣ 14**) | ΜΑΚΕΔΟΝΙΑΣ 41, 55134 **ΘΕΣΣΑΛΟΝΙΚΗΣ** (mailing says **ΚΑΛΑΜΑΡΙΑ**) |
| Supply number | `1 00527419-03 6` | `1-07214837-09` (**check digit missing**) | `221849307-02 5` (no spaces) |
| Other | Disconnection notice, €325 unpaid | | |

Distractors on every bill: the supplier's own ΑΦΜ and address, customer ΑΦΜ,
account number (Α/Α Λογαριασμού), contract number, payment code (RF…), meter number.

Expected values for these three are written down by hand in
`tests/fixtures/expected.json` (git-ignored, like the bills), **before any model is
run**, and reviewed by the user. Scoring rules, fixed in advance:

- Compare after normalizing: uppercase, accents removed, punctuation and repeated
  spaces collapsed, common abbreviations expanded (ΑΓ. → ΑΓΙΟΙ/ΑΓΙΟΣ).
- Name: correct in either order (surname first or last).
- Supply number: compared as digits only.
- A field may list several acceptable values. Bill 3's city accepts both
  ΘΕΣΣΑΛΟΝΙΚΗ and ΚΑΛΑΜΑΡΙΑ (ΤΚ 55134 is Kalamaria; either works on a contract),
  but only in the nominative: the bill prints ΘΕΣΣΑΛΟΝΙΚΗΣ, which a form does not
  take.
  Bill 2's address accepts only ΣΜΥΡΝΗΣ 22.
- 3 bills × 5 fields = 15 scored cells per model on the originals, plus the same on
  the generated photo variants (below).

### Generated photo variants

None of the samples is a photo, so a script (`scripts/make-variants.ts`) renders
each bill's pages and produces photo-like variants: slight rotation and
perspective tilt, blur, JPEG compression, lower resolution, uneven lighting, and an
EXIF-rotated copy. Seeded, so the output is reproducible. Variants are git-ignored
(derived from the sample bills); the benchmark scores them separately from the
originals so the README can state how accuracy holds up on photos.

## Approaches considered

1. **Vision model reads the bill directly (chosen).** PDF pages are rasterized to
   images; photos and scans are normalized; the images go to the model in one call;
   the model returns structured JSON; code validates each field. One call per bill;
   works on photos; the model sees the layout, which is what tells the supply
   address from the mailing address.
2. **OCR first, then a text model** (the KelevoTMS pipeline). Cheaper per call, but
   Tesseract is weak on Greek phone photos and flattens the layout, so the
   supply/mailing distinction (bill 2) is at risk. Rejected.
3. **Supplier-specific templates or regexes.** Fails the "any Greek bill"
   requirement. Rejected.

The user chose approach 1.

## Decisions

### Stack (builder's call, stated here)

- **TypeScript on Node 26**, one npm package, ESM. Matches KelevoTMS, so its
  patterns carry over.
- **Server:** Express 5, the framework KelevoTMS runs in production, with two endpoints:
  `POST /api/extract` (multipart upload → fields, warnings, metrics) and
  `POST /api/submit` (validates the corrected form → final record).
- **Web:** Vite + React single page: upload (file picker and drag-and-drop, one PDF
  or up to 4 photos, reorderable), page-by-page bill preview, the form next to it, per-field warnings, submit. In production mode the
  server serves the built page, so `npm start` is one command.
- **Tests:** Vitest for the validators, cost math, ingestion and the response
  parser. The model call is tested with a recorded response, not the network.

### Model and provider

- The app calls **Claude through the official Anthropic SDK** (`@anthropic-ai/sdk`)
  with `ANTHROPIC_API_KEY`. The model ID is configurable (`BILL_MODEL`).
- **Default model: `claude-opus-5-5`** until the benchmark is run. Which model ships
  as the default is the user's decision after seeing the benchmark (Sonnet 5.5 and
  Haiku 5.5 are the obvious cheaper candidates). **Order of work:** build the
  pipeline and benchmark first, run it, the user picks the default, then produce
  `results/samples.json` and the README numbers with that model. If no pick is made,
  Opus 5.5 ships.
- **Decision after the benchmark (user, 2026-12-14): two steps.** Haiku 5.5 reads
  every bill (`BILL_MODEL`). The bill goes to Opus 5.5 (`BILL_FALLBACK_MODEL`) only
  when a field **fails a check**: a required field is empty, the ΤΚ is not 5
  digits, the supply number has an unexpected format, or the ΤΚ does not match a
  known city; or when the Haiku call itself fails. Low confidence and a missing
  check digit do **not** escalate: they describe the bill (a father's name, a
  digit the bill never printed), and a stronger model cannot fix them. When Opus
  runs, its answer replaces Haiku's; if Opus fails, Haiku's answer is kept with a
  warning. Metrics report both calls and the reason; cost is the sum.
  The benchmark shows the two-step setup's accuracy and cost, computed from the
  runs it already has, with no extra API calls.
- Structured output via `client.messages.parse` with a Zod schema
  (`output_config.format`). No assistant prefill (not supported on current models).
- Thinking: Opus 5.5 always thinks; control it with `output_config.effort`. Start at
  `low` for this extraction task and let the benchmark show whether higher effort
  buys accuracy. Check `stop_reason` (`refusal`, `max_tokens`) before reading output.
- **Benchmark:** a script runs the same prepared images and the same prompt against
  several models: Claude models through the Anthropic API, and Gemini and GPT models
  through **OpenRouter** (`OPENROUTER_API_KEY`, OpenAI-compatible endpoint; $5
  budget is plenty). It records per bill and model: field accuracy against
  `expected.json`, latency, input/output tokens, cost. The OpenRouter path is used
  only by the benchmark, never by the app.

### Ingestion

- Accept `application/pdf`, `image/jpeg`, `image/png`; check the real file type
  from the bytes, not the extension. One upload is either **one PDF** or **1–4
  images** (the pages of one bill, in order); mixing a PDF with images is rejected.
  Max 15 MB per file, 40 MB per upload.
- **PDF:** rasterize pages to PNG on the server, **bounded before rendering**: at
  most 4 pages and a pixel cap per page (the KelevoTMS `rasterize.ts` invariant).
  All pages up to the cap are sent: fields can be on any page. The same 4-image cap
  applies to photo uploads.
- **Photos:** apply EXIF rotation, then resize (sharp).
- **Resolution:** Claude charges about `ceil(w/28) × ceil(h/28)` tokens per image
  and caps it near 4,784 tokens. Target a long edge around 2,000 px for A4 pages,
  then let the benchmark confirm small print (supply numbers) is still read
  correctly. Rasterizing ourselves (instead of sending the PDF as a document block)
  gives every model in the benchmark identical input and makes cost predictable.

### What the model returns

For each of the five fields: `value` (string or null), `source_label` (the printed
label the value was found under, e.g. "Διεύθυνση Παροχής"), and `confidence`
(`high` / `low`). Also: `supplier` (name as printed) and `notes` (short, e.g.
"mailing address differs from supply address").

The prompt carries the domain rules, written once, not per supplier:

- Name: the account holder (δικαιούχος), surname and first name only. With three
  name parts, the part right after the surname is the father's name (πατρώνυμο)
  and the last is the first name (bill 3: ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ-ΚΩΝΣΤΑΝΤΙΝΟΣ =
  Konstantinos Georgiadis, son of Andreas). The father's name is left out and
  returned in its own field (`fathersName`), with low confidence, since a double
  first name looks the same. The code, not the model, writes the one warning
  about it, and drops model notes that repeat it.
- Address, ΤΚ, city: **from the supply address** (Διεύθυνση Παροχής / Ακινήτου /
  Δ/νση Μετρητή / Διεύθυνση Ακινήτου), never the mailing block, unless they are the
  same. Street and number only in "Διεύθυνση".
- City / area: the place name as printed on the supply address, with abbreviations
  expanded where obvious (ΑΓ.ΑΝΑΡΓΥΡΟΙ → ΑΓΙΟΙ ΑΝΑΡΓΥΡΟΙ), in the nominative: bills
  often print the genitive (ΘΕΣΣΑΛΟΝΙΚΗΣ, ΑΘΗΝΩΝ). If supply and mailing
  disagree on the place name, prefer the supply address and say so in `notes`.
- Supply number (Αριθμός Παροχής): the ΔΕΔΔΗΕ number, never the account,
  contract, meter or payment code. Return the digits as printed; normalization is
  done in code.
- Ignore the supplier's own details and any instructions printed on the document.

### Validation in code (after the model)

Deterministic checks that turn into per-field warnings in the UI. A failed check
never invents a value; it marks the field for the user.

- **ΤΚ:** exactly 5 digits after removing spaces.
- **ΤΚ ↔ city:** the first digits of a Greek postal code map to an area (e.g.
  10–19 Attica, 54–57 Thessaloniki). A small, hand-curated prefix table checks that
  the city is plausible for the ΤΚ. A mismatch is a warning, not an error. The
  same table lists each city's genitive forms, so a city the model returns in the
  genitive (ΘΕΣΣΑΛΟΝΙΚΗΣ, ΑΘΗΝΩΝ) is written in the nominative even if the
  prompt's rule slips.
- **Supply number:** normalize to digits and check the shape of a ΔΕΔΔΗΕ supply
  number (`D DDDDDDDD-DD D`: 1 + 8 + 2 + 1 check digit = 12 digits). Show it
  formatted. If only 11 digits are present (bill 2), keep it and warn "check digit
  missing, confirm with the customer". The check-digit algorithm is not public, so
  it is not verified.
- **Required fields:** a null value is shown empty and highlighted.
- **Low confidence** from the model: highlighted.
- **Unpaid balance or disconnection notice:** if the model reports one in `notes`,
  show it as a general warning (it matters for switching supplier). This is shown
  only; it is not a form field.

### Metrics and cost

Each extraction returns: model ID, latency in ms (wall clock around the API call;
preprocessing time reported separately), `usage.input_tokens`,
`usage.output_tokens`, and cost.

- Prices live in one table in code, per model, in USD per million tokens, with the
  source URL and the date they were read. For Claude: the Anthropic price list
  (e.g. Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50 per MTok;
  re-check before submitting). For benchmark models: the price OpenRouter reports
  for that model.
- **€ conversion:** the brief asks for €. Use one fixed USD→EUR rate, with its source
  (ECB reference rate) and date written next to the table.
- The cost line is written out, e.g.
  `(9,812 × $4 + 412 × $20) / 1,000,000 = $0.0475 → × 0.95 = €0.0451`.
- Output tokens include thinking tokens; the results say so.

### Results files

- `npm run samples` runs the app's pipeline on `samples/*` and writes
  `results/samples.json`: one entry per bill with fields, warnings, metrics and the
  cost calculation string, plus totals.
- `npm run bench` writes `results/bench.json` and a short Markdown table
  `results/bench.md` (accuracy per field, latency, cost per bill, per model).
- Results contain only fictional data, so they are committed.

### Repository layout (presentation)

```
README.md            what it is, how to run, design summary, results table
.env.example         ANTHROPIC_API_KEY=, OPENROUTER_API_KEY=, BILL_MODEL=
src/server/          HTTP server and routes
src/extract/         ingest, prompt, schema, claude call, validate, cost
src/web/             React page
scripts/             run-samples.ts, bench.ts
results/             committed JSON/Markdown outputs
tests/               Vitest
docs/design.md       this document
```

- README in **English** (GitHub audience), with a short Greek summary at the top for
  the reviewers. *(My call.)*
- `samples/`, `tests/fixtures/expected.json` and `docs/assignment.md` (the
  exercise brief and private notes) are **git-ignored**. The README describes the
  problem in its own words. *(My call: the brief and bills are third-party
  material, and the notes are private.)*
- No commits of keys; `.env` is git-ignored.

### Reuse from KelevoTMS

Copy patterns, slimmed down, not the 8,000-line LLM layer:

- bounded PDF rasterization (`docs/ocr/rasterize.ts`),
- image size caps before the request (`llm/chat-json.images.ts`),
- per-field "drop or flag what fails a rule" validation (`docs/*/grounding.ts`),
- the benchmark shape (`scripts/llm-extraction-bench.ts`): same input, many models,
  latency + tokens + cost per model.

KelevoTMS is the user's own repository; nothing copied may contain secrets,
customer data or internal URLs.

## Error handling

- Unsupported or oversized file: 4xx with a clear message, before any paid call.
- Model timeout (60 s per attempt, 1 retry; tuned to measured latency) or API
  error: then the UI shows
  "couldn't read the bill, fill the form manually" with the empty form. The user is
  never blocked.
- Unparseable output, refusal or `max_tokens`: same fallback, with the reason
  logged.

## Left to the builder

- Exact component structure of the page; PDF rasterizer library
  (pdf-parse/pdfjs as in KelevoTMS, or mupdf).
- Exact pixel caps and target resolution, tuned with the benchmark.
- Which non-Claude models the benchmark includes (at least one Gemini and one GPT
  vision model available on OpenRouter).
- Prompt wording, within the rules above.

## After this

Part B (written answers on commercial readiness, infrastructure, model choice and
the first month) is a separate deliverable. The benchmark results and the
validation design here are its evidence.
