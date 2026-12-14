import { z } from "zod";

/** One form field as the model reports it. */
export const ModelField = z.object({
  value: z.string().nullable(),
  /** The label printed next to the value on the bill. */
  sourceLabel: z.string().nullable(),
  confidence: z.enum(["high", "low"]),
});

/** What the model returns for one bill. */
export const ExtractionSchema = z.object({
  fullName: ModelField,
  address: ModelField,
  postalCode: ModelField,
  city: ModelField,
  supplyNumber: ModelField,
  supplier: z.string().nullable(),
  arrearsNotice: z.boolean(),
  notes: z.array(z.string()),
});

export type ModelExtraction = z.infer<typeof ExtractionSchema>;
