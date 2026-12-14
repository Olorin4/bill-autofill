import type { ExtractResponse, FieldName, FormFields } from "../extract/types";

export type ExtractResult =
  | { ok: true; data: ExtractResponse }
  /** manual: the model failed; the user can still fill the form by hand. */
  | { ok: false; error: string; manual: boolean };

export type SubmitResult =
  | { ok: true; record: FormFields; warnings: Record<FieldName, string[]> }
  | { ok: false; error?: string; errors?: Partial<Record<FieldName, string>>; warnings?: Record<FieldName, string[]> };

const NETWORK_ERROR = "Σφάλμα σύνδεσης με τον διακομιστή.";
/** Must match CLIENT_HEADER in src/server/app.ts. */
const CLIENT = { "x-bill-autofill": "1" };

export async function extractBill(files: File[]): Promise<ExtractResult> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  try {
    const res = await fetch("/api/extract", { method: "POST", body: form, headers: CLIENT });
    const body = await res.json();
    if (res.ok) return { ok: true, data: body as ExtractResponse };
    return { ok: false, error: body.error ?? NETWORK_ERROR, manual: res.status === 502 };
  } catch {
    return { ok: false, error: NETWORK_ERROR, manual: false };
  }
}

export async function submitForm(fields: FormFields): Promise<SubmitResult> {
  try {
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json", ...CLIENT },
      body: JSON.stringify(fields),
    });
    return (await res.json()) as SubmitResult;
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }
}
