import type { FieldMeta, FieldName, FormFields } from "../extract/types";

const LABELS: Record<FieldName, string> = {
  fullName: "Ονοματεπώνυμο",
  address: "Διεύθυνση",
  postalCode: "ΤΚ",
  city: "Πόλη / Περιοχή",
  supplyNumber: "Αριθμός παροχής",
};

const HINTS: Partial<Record<FieldName, string>> = {
  fullName: "του δικαιούχου του λογαριασμού",
  address: "οδός και αριθμός της παροχής",
};

interface Props {
  fields: FormFields;
  meta: Record<FieldName, FieldMeta> | null;
  errors: Partial<Record<FieldName, string>>;
  onFieldChange: (name: FieldName, value: string) => void;
  onSubmit: () => void;
  busy: boolean;
}

export function BillForm({ fields, meta, errors, onFieldChange, onSubmit, busy }: Props) {
  return (
    <form
      className="bill-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {(Object.keys(LABELS) as FieldName[]).map((name) => {
        const m = meta?.[name];
        const error = errors[name];
        const flagged = Boolean(error) || (m && (m.confidence !== "high" || m.warnings.length > 0));
        return (
          <div key={name} className={`field${flagged ? " flagged" : ""}${error ? " error" : ""}`}>
            <label htmlFor={name}>
              {LABELS[name]}
              {HINTS[name] && <small> ({HINTS[name]})</small>}
            </label>
            <input
              id={name}
              value={fields[name]}
              inputMode={name === "postalCode" ? "numeric" : undefined}
              onChange={(e) => onFieldChange(name, e.target.value)}
            />
            {m?.confidence === "low" && <p className="hint">Αβέβαιη ανάγνωση· ελέγξτε την τιμή.</p>}
            {m?.confidence === "missing" && <p className="hint">Δεν βρέθηκε στον λογαριασμό.</p>}
            {error && <p className="hint">{error}</p>}
            {m?.warnings.filter((w) => w !== error).map((w) => (
              <p key={w} className="hint">
                {w}
              </p>
            ))}
            {m?.sourceLabel && <p className="source">Βρέθηκε στο: {m.sourceLabel}</p>}
          </div>
        );
      })}
      <button type="submit" className="primary" disabled={busy}>
        Υποβολή
      </button>
    </form>
  );
}
