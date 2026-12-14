import { useState } from "react";
import type { ExtractResponse, FieldMeta, FieldName, FormFields } from "../extract/types";
import { extractBill, submitForm } from "./api";
import { BillForm } from "./BillForm";
import { BillPreview } from "./BillPreview";
import { clearFieldFeedback } from "./feedback";
import { ReadingLock } from "./ReadingLock";
import { UploadPanel } from "./UploadPanel";

const EMPTY: FormFields = { fullName: "", address: "", postalCode: "", city: "", supplyNumber: "" };

type Stage = "upload" | "review" | "done";

/** Greek number formatting with a fixed number of decimals: 7,4 and 0,0016. */
const el = (n: number, decimals: number) =>
  n.toLocaleString("el-GR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export function App() {
  const [files, setFiles] = useState<File[]>([]);
  const [stage, setStage] = useState<Stage>("upload");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [fields, setFields] = useState<FormFields>(EMPTY);
  const [meta, setMeta] = useState<Record<FieldName, FieldMeta> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [record, setRecord] = useState<FormFields | null>(null);

  async function read() {
    setBusy(true);
    setMessage(null);
    const r = await extractBill(files);
    setBusy(false);
    if (r.ok) {
      setResult(r.data);
      setFields(r.data.fields);
      setMeta(r.data.fieldMeta);
      setErrors({});
      setStage("review");
    } else {
      setMessage(r.error);
      if (r.manual) {
        setResult(null);
        setMeta(null);
        setFields(EMPTY);
        setStage("review");
      }
    }
  }

  async function submit() {
    setBusy(true);
    setMessage(null);
    const r = await submitForm(fields);
    setBusy(false);
    if (r.ok) {
      setRecord(r.record);
      setStage("done");
    } else {
      setErrors(r.errors ?? {});
      setMessage(r.error ?? "Διορθώστε τα επισημασμένα πεδία.");
    }
  }

  function changeField(name: FieldName, value: string) {
    setFields({ ...fields, [name]: value });
    const cleared = clearFieldFeedback(meta, errors, name);
    setMeta(cleared.meta);
    setErrors(cleared.errors);
  }

  function restart() {
    setFiles([]);
    setResult(null);
    setMeta(null);
    setFields(EMPTY);
    setErrors({});
    setRecord(null);
    setMessage(null);
    setStage("upload");
  }

  return (
    <main>
      <header>
        <h1>Συμπλήρωση φόρμας από λογαριασμό ρεύματος</h1>
        {stage !== "upload" && (
          <button type="button" className="link" onClick={restart}>
            Νέος λογαριασμός
          </button>
        )}
      </header>

      {message && <p className="banner">{message}</p>}

      {stage === "upload" && (
        <ReadingLock busy={busy}>
          <UploadPanel files={files} onChange={setFiles} onSubmit={read} busy={busy} />
        </ReadingLock>
      )}

      {stage === "review" && (
        <div className="columns">
          <BillPreview files={files} />
          <div>
            {result && result.warnings.length > 0 && (
              <ul className="warnings">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <BillForm fields={fields} meta={meta} errors={errors} onFieldChange={changeField} onSubmit={submit} busy={busy} />
          </div>
        </div>
      )}

      {stage === "done" && record && (
        <section className="done">
          <h2>Υποβλήθηκε</h2>
          <pre>{JSON.stringify(record, null, 2)}</pre>
        </section>
      )}

      {result && (
        <footer className="metrics" title={result.metrics.cost.formula}>
          {result.supplier && <span>Πάροχος: {result.supplier}</span>}
          <span>
            Μοντέλο: {result.metrics.escalation ? `${result.metrics.escalation.from} → ` : ""}
            {result.metrics.model}
            {result.metrics.escalation && ` (επανέλεγχος: ${result.metrics.escalation.reasons.join(", ")})`}
          </span>
          <span>Χρόνος: {el(result.metrics.latencyMs / 1000, 1)} s</span>
          <span>
            Tokens: {result.metrics.inputTokens.toLocaleString("el-GR")} / {result.metrics.outputTokens.toLocaleString("el-GR")}
          </span>
          <span>Κόστος: €{el(result.metrics.cost.eur, 4)}</span>
        </footer>
      )}
    </main>
  );
}
