import { z } from "zod"
import { DocumentTypeSchema } from "./common"

// POST /documents
export const CreateDocumentBody = z.object({
  type: DocumentTypeSchema,
  title: z.string().trim().min(1).max(200).optional(),
})
export type CreateDocumentBody = z.infer<typeof CreateDocumentBody>

// GET /documents/:id/versions/:version
export const VersionParams = z.object({
  id: z.string().min(1),
  version: z.coerce.number().int().positive(),
})
export type VersionParams = z.infer<typeof VersionParams>

// POST /documents/:id/versions
export const CreateDocumentVersionBody = z.object({})
export type CreateDocumentVersionBody = z.infer<
  typeof CreateDocumentVersionBody
>
