import type { DocumentType, ValueStatus, VersionStatus } from "../schemas/common";
import type { DocumentFieldType } from "../fields";
import type { Progress } from "./common";

export type ReviewAction = "approved" | "corrected";

export type ReviewView = {
  id: string;
  action: ReviewAction;
  correctedValue: string | null;
  note: string | null;
  carriedFromVersion: number | null; // set when carried over from an earlier version
  createdAt: string;                 // ISO
};

export type PreviousValueView = {
  version: number;
  value: string | null;
  evidence: string | null;
  status: ValueStatus;
  latestReview: ReviewView | null;
};

export type ValueView = {
  id: string;
  field: string;
  type: DocumentFieldType;
  value: string | null;              // null = gap
  rawValue: string | null;
  evidence: string | null;
  gapReason: string | null;
  status: ValueStatus;
  finalValue: string | null;         // latest review's correctedValue if any, else value
  latestReview: ReviewView | null;
  previous: PreviousValueView | null;
  changed: boolean;
};

export type VersionListItem = {
  id: string;
  version: number;
  status: VersionStatus;
  createdAt: string;
};

export type VersionDetail = VersionListItem & {
  error: string | null;
  parsedText: string | null;
};

export type DocumentDetail = {
  id: string;
  type: DocumentType;
  title: string;
  createdAt: string;
  updatedAt: string;
  currentVersion: VersionDetail;
  versions: VersionListItem[];
  progress: Progress;
  values: ValueView[];
};

// GET /documents/:id/versions/:version — same view as DocumentDetail, but
// pinned to the requested version instead of the current one.
export type DocumentVersionDetail = Omit<DocumentDetail, "currentVersion"> & {
  version: VersionDetail;
  isCurrent: boolean;
};
