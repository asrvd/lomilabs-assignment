import { z } from "zod";

export const DocumentTypeSchema = z.enum(["invoice", "lease", "market_report"]);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const VersionStatusSchema = z.enum([
  "queued",
  "extracting",
  "extracted",
  "failed",
  "superseded",
]);
export type VersionStatus = z.infer<typeof VersionStatusSchema>;

export const ValueStatusSchema = z.enum([
  "pending",
  "approved",
  "corrected",
  "carried_over",
]);
export type ValueStatus = z.infer<typeof ValueStatusSchema>;

export const IdParams = z.object({ id: z.string().min(1) });
export type IdParams = z.infer<typeof IdParams>;

export const ApiErrorSchema = z.object({
  error: z.string(),            // machine-readable code, e.g. "invalid_body"
  message: z.string(),          // human-readable
  issues: z.array(z.unknown()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ProgressSchema = z.object({
  pending: z.number().int(),
  approved: z.number().int(),
  corrected: z.number().int(),
  carried_over: z.number().int(),
  total: z.number().int(),
});
export type Progress = z.infer<typeof ProgressSchema>;
