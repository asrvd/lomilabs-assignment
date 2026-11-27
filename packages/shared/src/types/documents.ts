import type { DocumentType, VersionStatus } from "../schemas/common";
import type { Progress } from "./common";

export type VersionSummary = {
  id: string;
  version: number;
  status: VersionStatus;
  error: string | null;
  createdAt: string; // ISO
};

// POST /documents and POST /documents/:id/versions
export type UploadResponse = {
  id: string;
  type: DocumentType;
  title: string;
  currentVersion: VersionSummary;
  superseded?: { version: number };
};

// GET /documents
export type DocumentListItem = {
  id: string;
  type: DocumentType;
  title: string;
  currentVersion: VersionSummary;
  progress: Progress;
  createdAt: string; // ISO
  updatedAt: string; // ISO
};
