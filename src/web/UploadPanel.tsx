import { useState, type DragEvent } from "react";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
const MAX_IMAGES = 4;

interface Props {
  files: File[];
  onChange: (files: File[]) => void;
  onSubmit: () => void;
  busy: boolean;
}

/** One PDF, or up to 4 photos of the pages of one bill, in page order. */
export function UploadPanel({ files, onChange, onSubmit, busy }: Props) {
  const [note, setNote] = useState<string | null>(null);

  function add(incoming: File[]) {
    setNote(null);
    const pdf = incoming.find((f) => f.type === "application/pdf");
    if (pdf) {
      if (incoming.length > 1) setNote("Κρατήθηκε μόνο το PDF.");
      onChange([pdf]);
      return;
    }
    const images = [...files.filter((f) => f.type !== "application/pdf"), ...incoming];
    if (images.length > MAX_IMAGES) setNote(`Έως ${MAX_IMAGES} φωτογραφίες ανά λογαριασμό.`);
    onChange(images.slice(0, MAX_IMAGES));
  }

  function move(i: number, by: -1 | 1) {
    const next = [...files];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    add([...e.dataTransfer.files]);
  }

  return (
    <section className="upload" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <label className="dropzone">
        <input
          type="file"
          accept={ACCEPT}
          multiple
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <strong>Επιλέξτε ή σύρετε εδώ τον λογαριασμό</strong>
        <span>Ένα PDF ή έως 4 φωτογραφίες (JPG, PNG), μία ανά σελίδα</span>
      </label>

      {files.length > 0 && (
        <ol className="file-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="file-name">{f.name}</span>
              {files.length > 1 && (
                <>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Μετακίνηση πάνω">
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === files.length - 1} aria-label="Μετακίνηση κάτω">
                    ↓
                  </button>
                </>
              )}
              <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="Αφαίρεση">
                ×
              </button>
            </li>
          ))}
        </ol>
      )}
      {note && <p className="note">{note}</p>}

      <button type="button" className="primary" onClick={onSubmit} disabled={files.length === 0 || busy}>
        {busy ? "Ανάγνωση…" : "Ανάγνωση λογαριασμού"}
      </button>
    </section>
  );
}
