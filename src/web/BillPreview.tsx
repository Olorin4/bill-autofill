import { useEffect, useMemo } from "react";

/** Shows the uploaded bill next to the form, so each value can be checked against it. */
export function BillPreview({ files }: { files: File[] }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  if (files.length === 0) return null;
  if (files[0]!.type === "application/pdf") {
    return <object className="preview-pdf" data={urls[0]} type="application/pdf" aria-label="Λογαριασμός" />;
  }
  return (
    <div className="preview-images">
      {urls.map((u, i) => (
        <img key={u} src={u} alt={`Σελίδα ${i + 1}`} />
      ))}
    </div>
  );
}
