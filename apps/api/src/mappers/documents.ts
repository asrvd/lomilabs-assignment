import type { Document, DocumentVersion } from "@lomi/db";
import {
  DocumentFields,
  type DocumentDetail,
  type DocumentListItem,
  type DocumentVersionDetail,
  type Progress,
  type ReviewView,
  type UploadResponse,
  type ValueView,
  type VersionListItem,
  type VersionSummary,
} from "@lomi/shared";
import type {
  ProgressCounts,
  ValueWithLineage,
  getDocumentAtVersion,
} from "../services/documents.service";

export function toVersionSummary(v: DocumentVersion): VersionSummary {
  return {
    id: v.id,
    version: v.version,
    status: v.status,
    error: v.error,
    createdAt: v.createdAt.toISOString(),
  };
}

export function toUploadResponse(r: { document: Document; version: DocumentVersion }): UploadResponse {
  return {
    id: r.document.id,
    type: r.document.type,
    title: r.document.title,
    currentVersion: toVersionSummary(r.version),
  };
}

export function toProgress(c: ProgressCounts): Progress {
  const pending = c.pending ?? 0;
  const approved = c.approved ?? 0;
  const corrected = c.corrected ?? 0;
  const carried_over = c.carried_over ?? 0;
  return { pending, approved, corrected, carried_over, total: pending + approved + corrected + carried_over };
}

export function toDocumentListItem(r: {
  document: Document;
  version: DocumentVersion;
  progress: ProgressCounts;
}): DocumentListItem {
  return {
    id: r.document.id,
    type: r.document.type,
    title: r.document.title,
    currentVersion: toVersionSummary(r.version),
    progress: toProgress(r.progress),
    createdAt: r.document.createdAt.toISOString(),
    updatedAt: r.document.updatedAt.toISOString(),
  };
}

type Review = ValueWithLineage["reviews"][number];

function toReviewView(r: Review | undefined): ReviewView | null {
  if (!r) return null;
  return {
    id: r.id,
    action: r.action,
    correctedValue: r.correctedValue,
    note: r.note,
    carriedFromVersion: r.carriedFrom?.value.version.version ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

function finalValue(value: string | null, review: ReviewView | null) {
  return review?.action === "corrected" ? review.correctedValue : value;
}

export function toValueView(v: ValueWithLineage, fieldType: ValueView["type"]): ValueView {
  const latestReview = toReviewView(v.reviews[0]);
  const prev = v.previousValue;
  const previous = prev
    ? {
        version: prev.version.version,
        value: prev.value,
        evidence: prev.evidence,
        status: prev.status,
        latestReview: toReviewView(prev.reviews[0]),
      }
    : null;
  return {
    id: v.id,
    field: v.field,
    type: fieldType,
    value: v.value,
    rawValue: v.rawValue,
    evidence: v.evidence,
    gapReason: v.gapReason,
    status: v.status,
    finalValue: finalValue(v.value, latestReview),
    latestReview,
    previous,
    // TODO: revisit once carry-over is implemented — decide whether this should
    // compare final (reviewed) values and how carried_over values count.
    changed: previous !== null && previous.value !== v.value,
  };
}

type DocumentAtVersion = Awaited<ReturnType<typeof getDocumentAtVersion>>;

function buildDetail(r: DocumentAtVersion) {
  const defs = DocumentFields[r.document.type];
  const byField = new Map(r.version.values.map((v) => [v.field, v]));
  // Values outside the schema shouldn't exist, but are kept (at the end) rather than dropped.
  const known = new Set(defs.map((d) => d.field));
  const values: ValueView[] = [
    ...defs.flatMap((d) => {
      const v = byField.get(d.field);
      return v ? [toValueView(v, d.type)] : [];
    }),
    ...r.version.values.filter((v) => !known.has(v.field)).map((v) => toValueView(v, "string")),
  ];

  const versions: VersionListItem[] = r.document.versions.map((v) => ({
    id: v.id,
    version: v.version,
    status: v.status,
    createdAt: v.createdAt.toISOString(),
  }));

  return {
    base: {
      id: r.document.id,
      type: r.document.type,
      title: r.document.title,
      createdAt: r.document.createdAt.toISOString(),
      updatedAt: r.document.updatedAt.toISOString(),
      versions,
      progress: toProgress(r.progress),
      values,
    },
    version: {
      id: r.version.id,
      version: r.version.version,
      status: r.version.status,
      createdAt: r.version.createdAt.toISOString(),
      error: r.version.error,
      parsedText: r.version.parsedText,
    },
  };
}

export function toDocumentDetail(r: DocumentAtVersion): DocumentDetail {
  const { base, version } = buildDetail(r);
  return { ...base, currentVersion: version };
}

export function toDocumentVersionDetail(r: DocumentAtVersion): DocumentVersionDetail {
  const { base, version } = buildDetail(r);
  return { ...base, version, isCurrent: r.isCurrent };
}
