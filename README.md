# Bill Autofill

> **Στα ελληνικά.** Ο χρήστης ανεβάζει έναν λογαριασμό ρεύματος (PDF ή έως 4
> φωτογραφίες) και η φόρμα σύμβασης συμπληρώνεται αυτόματα: ονοματεπώνυμο,
> διεύθυνση παροχής, ΤΚ, πόλη και αριθμός παροχής. Την ανάγνωση κάνει το
> Claude Haiku 5.5. Αν κάποιο πεδίο αποτύχει στους ελέγχους, ο λογαριασμός
> ξαναδιαβάζεται από το Claude Opus 5.5. Ο χρήστης ελέγχει τα επισημασμένα πεδία,
> διορθώνει και υποβάλλει. Στους 3 λογαριασμούς-δείγματα όλα τα πεδία βγήκαν
> σωστά, με κόστος περίπου €0,0016 ανά λογαριασμό. Αποτελέσματα:
> [`results/samples.json`](results/samples.json). Σύγκριση μοντέλων:
> [`results/bench.md`](results/bench.md).

Upload a Greek household electricity bill (a PDF, or 1–4 phone photos, one per
page) and a vision language model fills in the form an energy sales office uses
to sign a new supply contract. The user checks the flagged values, corrects what
is wrong, and submits.

![The review screen: bill photos on the left, the filled form on the right](docs/screenshot.png)

## Run it

Needs Node 26 and an Anthropic API key.

```bash
cp .env.example .env      # then put your key in ANTHROPIC_API_KEY
npm install
npm start                 # builds the page and serves it on http://localhost:4200
```

| Command | What it does |
|---|---|
| `npm run dev` | API on :4200, restarted by nodemon when server code or `.env` changes; page with hot reload on :4201 (open this one) |
| `npm test` | Unit and HTTP tests (no network, no API key) |
| `npm run typecheck` | TypeScript, strict |
| `npm run samples` | Runs the 3 sample bills through the app's pipeline → `results/samples.json` |
| `npm run variants` | Makes photo-like copies of the sample pages (tilt, blur, low resolution, EXIF rotation) |
| `npm run bench` | Compares models on the samples and variants → `results/bench.md` (prints a cost estimate; add `-- --yes` to run) |

The key is read from the environment only (`.env` is git-ignored). Settings, in
`.env`:

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | – | required |
| `BILL_MODEL` | `claude-haiku-5-5` | reads every bill |
| `BILL_FALLBACK_MODEL` | `claude-opus-5-5` | rereads a bill whose fields fail a check; empty turns it off |
| `BILL_EFFORT` | `low` | Claude effort level |
| `HOST` / `PORT` | `127.0.0.1` / `4200` | localhost only by default: the server spends your key and has no login |
| `OPENROUTER_API_KEY` | – | only for the benchmark's non-Claude models |

The sample bills are not in the repository. Put PDFs in `samples/` to run the
scripts on them.

## How it works

```
upload (1 PDF or 1–4 photos)
  │  file type from bytes · size limits · HEIC rejected with a clear message
  ▼
page images                       src/extract/ingest.ts, rasterize.ts
  │  PDF pages rendered at a 2000 px long edge (at most 4 pages; size fixed before rendering)
  │  photos rotated by EXIF and downscaled · all pages JPEG
  ▼
Claude Haiku 5.5                  src/extract/claude.ts, prompt.ts, schema.ts
  │  all pages in one call · structured output (Zod schema)
  │  per field: value, the printed label it was found under, confidence
  ▼
checks in code                    src/extract/validate.ts, postal.ts
  │  supply number shape · ΤΚ = 5 digits · ΤΚ matches known city · required fields
  │  Latin look-alike letters in Greek words fixed
  ├─ a field failed a check, or the call failed ──► Claude Opus 5.5 rereads the bill
  ▼
form for review                   src/web/
     flagged fields, the bill next to the form, warnings (unpaid balance, missing check digit)
```

Decisions that matter most:

- **Supply address, not mailing address.** The contract is for the property, so
  address, ΤΚ and city come from the supply address ("Διεύθυνση Παροχής",
  "Δ/νση Μετρητή" …). On the NRG sample the mailing address is ΣΜΥΡΝΗΣ 14 and the
  supply address is ΣΜΥΡΝΗΣ 22. A different mailing address gets one warning that
  shows it.
- **The supply number is checked, not trusted.** A ΔΕΔΔΗΕ number has 12 digits,
  printed as `D DDDDDDDD-DD D`. Bills print it with or without spaces, and some
  leave out the check digit. An 11-digit number is kept and flagged. Any other
  length, such as an account number or an RF payment code in the wrong field,
  counts as a failed check.
- **The father's name is left out.** With three name parts, the one after the
  surname is the father's name (πατρώνυμο). It gets one warning, and the name is
  flagged for review, since a double first name looks the same.
- **The city is written in the nominative.** Bills often print the place in the
  genitive (ΘΕΣΣΑΛΟΝΙΚΗΣ, ΑΘΗΝΩΝ), which a form does not take. The prompt asks for
  the nominative, and the code converts the genitive of the cities it knows.
- **The code writes the warnings.** The model reports facts (the father's name,
  the mailing address, unpaid balance) in fields of their own, and the code turns
  them into fixed Greek sentences, so each warning appears once, worded the same
  way every time.
- **A wrong value is never shown as certain.** Low confidence, a missing value or
  a failed check highlights the field. The model is told to return null rather
  than guess.
- **No supplier templates.** The rules in the prompt describe Greek bills in
  general, so a bill from a supplier we have never seen is read the same way. The
  prompt's examples deliberately do not reuse values from the sample bills.
- **Rasterize PDFs ourselves.** This gives every model identical input and a
  predictable image token cost.

The full reasoning is in [`docs/design.md`](docs/design.md). The build plan is in
[`docs/plan.md`](docs/plan.md).

## Results on the 3 sample bills

From [`results/samples.json`](results/samples.json): Haiku 5.5 first, Opus 5.5
only on a failed check (none of the three needed it). All 15 fields came back
correct.

| Bill | Supplier | Pages | Model time | Tokens in / out | Cost |
|---|---|---|---|---|---|
| logariasmos_1 | ΔΕΗ | 2 | 11.7 s | 9,570 / 997 | €0.0014 |
| logariasmos_2 | NRG | 2 | 8.8 s | 9,714 / 1,380 | €0.0015 |
| logariasmos_3 | Protergia | 3 | 10.1 s | 13,389 / 1,338 | €0.0019 |
| **Total** | | | 30.7 s | 32,673 / 3,715 | **€0.0048** |

How the cost is calculated, for bill 2 (Anthropic list price for Haiku 5.5: $0.10
per million input tokens, $0.50 per million output tokens; ECB rate 1.0754
USD/EUR on 2026-12-14):

```
(9,714 × $0.10 + 1,380 × $0.50) / 1,000,000 = $0.0017 → $0.0017 / 1.0754 USD/EUR = €0.0015
```

Output tokens include the model's thinking, which is billed as output. "Model
time" is the API call only. Turning the PDF pages into images takes another
0.5–0.6 s.

## Model comparison

From [`results/bench.md`](results/bench.md): the 3 bills plus 12 generated photo
variants (tilted with uneven light, blurry, low resolution, EXIF-rotated), 75
fields per model, scored against answers written down before any model ran.

| Model | Correct fields | Median time | € per bill |
|---|---|---|---|
| Claude Opus 5.5 | 75/75 | 6.1 s | 0.0445 |
| Claude Sonnet 5.5 | 74/75 | 4.7 s | 0.0226 |
| Claude Haiku 5.5 | 75/75 | 6.9 s | 0.0015 |
| Gemini 3.8 Flash (via OpenRouter) | 75/75 | 14.1 s | 0.0084 |
| Gemini 3.5 Flash-Lite (via OpenRouter) | 72/75 | 4.0 s | 0.0019 |
| GPT-6 Luna (via OpenRouter) | 75/75 | 6.4 s | 0.0010 |
| **Haiku 5.5 → Opus 5.5 on failed checks** | **75/75** | 6.9 s | **0.0015** |

On this set, accuracy barely separates the models: three distinct bills are too
few. Cost does. Opus costs about 30 times more than Haiku for the same score.
Haiku reads every bill. Opus is kept for the bills where a check fails, which
happened 0 times in 15 here. Sonnet's one miss is bill 3's name on one photo
variant: it kept the father's name. Gemini 3.5 Flash-Lite is the fastest, but on
bill 3 it returned the father's name as the first name (ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ) in 3
of 5 runs: a wrong value that looks right and that no check can catch.

The city is scored in the nominative only (ΘΕΣΣΑΛΟΝΙΚΗ, not the ΘΕΣΣΑΛΟΝΙΚΗΣ the
bill prints).

## Limits

- The supply number's check digit is not verified: its algorithm is not public.
- The ΤΚ ↔ city check covers major cities only. An unknown city is not flagged, and
  its genitive is converted only if the model follows the prompt.
- The photo variants are generated from clean PDFs, not real phone photos.
- Nothing is stored: "submit" validates and returns the final record.
- HEIC photos (the iPhone default) are rejected with a message to save as JPG.

## License

MIT, see [LICENSE](LICENSE).
