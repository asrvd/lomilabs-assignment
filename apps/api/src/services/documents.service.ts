import { createHash, randomUUID } from "node:crypto";
import { prisma, type Prisma } from "@lomi/db";
import type { DocumentType, ValueStatus } from "@lomi/shared";
import { storage } from "@lomi/storage";
import { enqueueExtraction } from "../lib/queue";
import { AppError } from "../lib/errors";

type CreateDocumentInput = {
  type: DocumentType;
  title: string;
  file: Buffer;
};

export async function createDocument({ type, title, file }: CreateDocumentInput) {
  if (file.subarray(0, 5).toString() !== "%PDF-") {
    throw new AppError(400, "invalid_file", "File is not a valid PDF");
  }

  const documentId = randomUUID();
  const filePath = `documents/${documentId}/v1.pdf`;
  const fileHash = createHash("sha256").update(file).digest("hex");

  await storage.put(filePath, file);

  const { document, version } = await prisma.$transaction(async (tx) => {
    const document = await tx.document.create({
      data: { id: documentId, type, title },
    });
    const version = await tx.documentVersion.create({
      data: { documentId, version: 1, filePath, fileHash },
    });
    return { document, version };
  });

  await enqueueExtraction(version.id);

  return { document, version };
}

// ---------------------------------------------------------------------------
// Reads

const latestReview = {
  orderBy: { createdAt: "desc" },
  take: 1,
  include: {
    carriedFrom: {
      select: { value: { select: { version: { select: { version: true } } } } },
    },
  },
} satisfies Prisma.ExtractedValue$reviewsArgs;

export const valueInclude = {
  reviews: latestReview,
  previousValue: {
    include: {
      version: { select: { version: true } },
      reviews: latestReview,
    },
  },
} satisfies Prisma.ExtractedValueInclude;

export type ValueWithLineage = Prisma.ExtractedValueGetPayload<{ include: typeof valueInclude }>;

const versionListSelect = {
  id: true,
  version: true,
  status: true,
  createdAt: true,
} satisfies Prisma.DocumentVersionSelect;

export type ProgressCounts = Partial<Record<ValueStatus, number>>;

async function progressByVersion(versionIds: string[]) {
  const rows = await prisma.extractedValue.groupBy({
    by: ["versionId", "status"],
    where: { versionId: { in: versionIds } },
    _count: { _all: true },
  });
  const out = new Map<string, ProgressCounts>();
  for (const r of rows) {
    const counts = out.get(r.versionId) ?? {};
    counts[r.status] = r._count._all;
    out.set(r.versionId, counts);
  }
  return out;
}

export async function listDocuments() {
  const documents = await prisma.document.findMany({
    orderBy: { updatedAt: "desc" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  const progress = await progressByVersion(
    documents.flatMap((d) => d.versions.map((v) => v.id)),
  );
  return documents
    .filter((d) => d.versions[0]) // every document is created with v1; guard anyway
    .map((d) => {
      const version = d.versions[0]!;
      return { document: d, version, progress: progress.get(version.id) ?? {} };
    });
}

/**
 * Loads a document pinned to one version (the current one when `versionNumber` is
 * omitted), with its version list, values (plus lineage) and progress counts.
 */
export async function getDocumentAtVersion(documentId: string, versionNumber?: number) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: { versions: { orderBy: { version: "desc" }, select: versionListSelect } },
  });
  if (!document || document.versions.length === 0) {
    throw new AppError(404, "not_found", "Document not found");
  }

  const current = document.versions[0]!;
  const target =
    versionNumber === undefined
      ? current
      : document.versions.find((v) => v.version === versionNumber);
  if (!target) throw new AppError(404, "not_found", "Version not found");

  const [version, progress] = await Promise.all([
    prisma.documentVersion.findUniqueOrThrow({
      where: { id: target.id },
      include: { values: { include: valueInclude } },
    }),
    progressByVersion([target.id]),
  ]);

  return {
    document,
    version,
    isCurrent: target.id === current.id,
    progress: progress.get(target.id) ?? {},
  };
}

export async function getDocumentProgress(documentId: string) {
  const current = await prisma.documentVersion.findFirst({
    where: { documentId },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  if (!current) throw new AppError(404, "not_found", "Document not found");
  const progress = await progressByVersion([current.id]);
  return progress.get(current.id) ?? {};
}
