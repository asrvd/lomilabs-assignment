import { z } from "zod";
import { DocumentTypeSchema, ProgressSchema, VersionStatusSchema } from "./common";

export const CreateDocumentBody = z.object({
  type: DocumentTypeSchema,
  title: z.string().trim().min(1).max(200).optional(),
});
export type CreateDocumentBody = z.infer<typeof CreateDocumentBody>;

export const VersionSummarySchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: VersionStatusSchema,
  error: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type VersionSummary = z.infer<typeof VersionSummarySchema>;

// POST /documents and POST /documents/:id/versions
export const UploadResponseSchema = z.object({
  id: z.string(),
  type: DocumentTypeSchema,
  title: z.string(),
  currentVersion: VersionSummarySchema,
  superseded: z.object({ version: z.number().int() }).optional(),
});
export type UploadResponse = z.infer<typeof UploadResponseSchema>;

// GET /documents
export const DocumentListItemSchema = z.object({
  id: z.string(),
  type: DocumentTypeSchema,
  title: z.string(),
  currentVersion: VersionSummarySchema,
  progress: ProgressSchema,
  updatedAt: z.iso.datetime(),
});
export type DocumentListItem = z.infer<typeof DocumentListItemSchema>;
