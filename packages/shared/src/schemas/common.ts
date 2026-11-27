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
