import type { FieldMeta, FieldName } from "../extract/types";

/**
 * Once the user edits a field, the model's doubts and the last submit's error
 * about that field no longer describe what is in it: clear them. The label it
 * was found under stays, as a pointer back to the bill.
 */
export function clearFieldFeedback(
  meta: Record<FieldName, FieldMeta> | null,
  errors: Partial<Record<FieldName, string>>,
  name: FieldName,
): { meta: Record<FieldName, FieldMeta> | null; errors: Partial<Record<FieldName, string>> } {
  const { [name]: _cleared, ...rest } = errors;
  if (!meta) return { meta: null, errors: rest };
  return { meta: { ...meta, [name]: { ...meta[name], confidence: "high", warnings: [] } }, errors: rest };
}
