# Model benchmark

Run 2026-12-14. 15 inputs per model: the 3 sample bills and their generated photo variants (phone, blurry, lowres, exif).
Claude effort: low. Prices: Claude from https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-14); others from the OpenRouter models API. € at ECB euro reference rate USD/EUR, 2026-12-14.
Scoring rules: docs/design.md. An error counts as 0 of 5 fields; means and latency are over successful calls.

The last row is the app's two-step setup, computed from the runs above with no extra calls: claude-haiku-5-5 reads every bill, and the bill goes to claude-opus-5-5 only when a field fails a check. It escalated 0 of 15 bills.

## Per model

| Model | Originals | Photo variants | Errors | Median latency | Mean tokens in / out | Mean € per bill |
|---|---|---|---|---|---|---|
| claude-opus-5-5 | 15/15 (100%) | 60/60 (100%) | 0 | 6.1 s | 9,753 / 440 | €0.0445 |
| claude-sonnet-5-5 | 15/15 (100%) | 59/60 (98%) | 0 | 4.7 s | 9,753 / 485 | €0.0226 |
| claude-haiku-5-5 | 15/15 (100%) | 60/60 (100%) | 0 | 6.9 s | 9,753 / 1,362 | €0.0015 |
| google/gemini-3.8-flash | 15/15 (100%) | 60/60 (100%) | 0 | 14.1 s | 4,381 / 1,317 | €0.0084 |
| google/gemini-3.5-flash-lite | 14/15 (93%) | 58/60 (97%) | 0 | 4.0 s | 4,381 / 279 | €0.0019 |
| openai/gpt-6-luna | 15/15 (100%) | 60/60 (100%) | 0 | 6.4 s | 8,158 / 605 | €0.0010 |
| claude-haiku-5-5 → claude-opus-5-5 | 15/15 (100%) | 60/60 (100%) | 0 | 6.9 s | 9,753 / 1,362 | €0.0015 |

## Per field (correct / runs, originals and variants together)

| Model | fullName | address | postalCode | city | supplyNumber |
|---|---|---|---|---|---|
| claude-opus-5-5 | 15/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| claude-sonnet-5-5 | 14/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| claude-haiku-5-5 | 15/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| google/gemini-3.8-flash | 15/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| google/gemini-3.5-flash-lite | 12/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| openai/gpt-6-luna | 15/15 | 15/15 | 15/15 | 15/15 | 15/15 |
| claude-haiku-5-5 → claude-opus-5-5 | 15/15 | 15/15 | 15/15 | 15/15 | 15/15 |

## Every wrong value

| Model | Bill | Variant | Field | Got | Expected |
|---|---|---|---|---|---|
| claude-sonnet-5-5 | logariasmos_3 | blurry | fullName | ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ-ΚΩΝΣΤΑΝΤΙΝΟΣ | ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ |
| google/gemini-3.5-flash-lite | logariasmos_3 | original | fullName | ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ | ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ |
| google/gemini-3.5-flash-lite | logariasmos_3 | exif | fullName | ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ | ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ |
| google/gemini-3.5-flash-lite | logariasmos_3 | phone | fullName | ΓΕΩΡΓΙΑΔΗΣ ΑΝΔΡΕΑΣ | ΓΕΩΡΓΙΑΔΗΣ ΚΩΝΣΤΑΝΤΙΝΟΣ |
