import type { Document, DocumentVersion } from "@lomi/db";
import type { UploadResponse } from "@lomi/shared";

export function toUploadResponse(r: { document: Document; version: DocumentVersion }): UploadResponse {
  return {
    id: r.document.id,
    type: r.document.type,
    title: r.document.title,
    currentVersion: {
      id: r.version.id,
      version: r.version.version,
      status: r.version.status,
      error: r.version.error,
      createdAt: r.version.createdAt.toISOString(),
    },
  };
}
