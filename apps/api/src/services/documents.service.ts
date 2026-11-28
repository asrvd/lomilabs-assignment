import { prisma, type Prisma, PrismaClientKnownRequestError } from "@lomi/db"
import type { DocumentType, ValueStatus } from "@lomi/shared"
import { storage } from "@lomi/storage"
import { createHash, randomUUID } from "node:crypto"
import { AppError } from "../lib/errors"
import { enqueueExtraction } from "../lib/queue"

type CreateDocumentInput = {
  type: DocumentType
  title: string
  file: Buffer
}

function isPDF(file: Buffer) {
  return file.subarray(0, 5).toString() === "%PDF-"
}

export async function createDocument({
  type,
  title,
  file,
}: CreateDocumentInput) {
  if (!isPDF(file)) {
    throw new AppError(400, "invalid_file", "File is not a valid PDF")
  }

  const fileHash = createHash("sha256").update(file).digest("hex")
  const existing = await prisma.documentVersion.findFirst({
    where: { fileHash },
    select: { version: true, document: { select: { title: true } } },
  })
  if (existing) {
    throw new AppError(
      409,
      "duplicate",
      `This file was already uploaded as v${existing.version} of "${existing.document.title}"`
    )
  }

  const documentId = randomUUID()
  const filePath = `documents/${documentId}/v1.pdf`

  await storage.put(filePath, file)

  const { document, version } = await prisma.$transaction(async (tx) => {
    const document = await tx.document.create({
      data: { id: documentId, type, title },
    })
    const version = await tx.documentVersion.create({
      data: { documentId, version: 1, filePath, fileHash },
    })
    return { document, version }
  })

  await enqueueExtraction(version.id)

  return { document, version }
}

const latestReview = {
  orderBy: { createdAt: "desc" },
  take: 1,
  include: {
    carriedFrom: {
      select: { value: { select: { version: { select: { version: true } } } } },
    },
  },
} satisfies Prisma.ExtractedValue$reviewsArgs

export const valueInclude = {
  reviews: latestReview,
  previousValue: {
    include: {
      version: { select: { version: true } },
      reviews: latestReview,
    },
  },
} satisfies Prisma.ExtractedValueInclude

export type ValueWithLineage = Prisma.ExtractedValueGetPayload<{
  include: typeof valueInclude
}>

const versionListSelect = {
  id: true,
  version: true,
  status: true,
  createdAt: true,
} satisfies Prisma.DocumentVersionSelect

export type ProgressCounts = Partial<Record<ValueStatus, number>>

async function progressByVersion(versionIds: string[]) {
  const rows = await prisma.extractedValue.groupBy({
    by: ["versionId", "status"],
    where: { versionId: { in: versionIds } },
    _count: { _all: true },
  })
  const out = new Map<string, ProgressCounts>()
  for (const r of rows) {
    const counts = out.get(r.versionId) ?? {}
    counts[r.status] = r._count._all
    out.set(r.versionId, counts)
  }
  return out
}

export async function listDocuments() {
  const documents = await prisma.document.findMany({
    orderBy: { updatedAt: "desc" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  })
  const progress = await progressByVersion(
    documents.flatMap((d) => d.versions.map((v) => v.id))
  )
  return documents
    .filter((d) => d.versions[0]) // every document is created with v1; guard anyway
    .map((d) => {
      const version = d.versions[0]!
      return { document: d, version, progress: progress.get(version.id) ?? {} }
    })
}

export async function getDocumentAtVersion(
  documentId: string,
  versionNumber?: number
) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      versions: { orderBy: { version: "desc" }, select: versionListSelect },
    },
  })
  if (!document || document.versions.length === 0) {
    throw new AppError(404, "not_found", "Document not found")
  }

  const current = document.versions[0]!
  const target =
    versionNumber === undefined
      ? current
      : document.versions.find((v) => v.version === versionNumber)
  if (!target) throw new AppError(404, "not_found", "Version not found")

  const [version, progress] = await Promise.all([
    prisma.documentVersion.findUniqueOrThrow({
      where: { id: target.id },
      include: { values: { include: valueInclude } },
    }),
    progressByVersion([target.id]),
  ])

  return {
    document,
    version,
    isCurrent: target.id === current.id,
    progress: progress.get(target.id) ?? {},
  }
}

export async function getDocumentProgress(documentId: string) {
  const current = await prisma.documentVersion.findFirst({
    where: { documentId },
    orderBy: { version: "desc" },
    select: { id: true },
  })
  if (!current) throw new AppError(404, "not_found", "Document not found")
  const progress = await progressByVersion([current.id])
  return progress.get(current.id) ?? {}
}

export async function createVersion(documentId: string, fileBuffer: Buffer) {
  if (!isPDF(fileBuffer)) {
    throw new AppError(400, "invalid_file", "File is not a valid PDF")
  }

  const latest = await prisma.documentVersion.findFirst({
    where: { documentId },
    orderBy: { version: "desc" },
    include: { document: true },
  })
  if (!latest) {
    throw new AppError(404, "not_found", "document not found")
  }

  const currentFileHash = createHash("sha256").update(fileBuffer).digest("hex")

  if (currentFileHash === latest.fileHash) {
    throw new AppError(
      409,
      "duplicate",
      "file is a duplicate of the previous version"
    )
  }

  const nextVersionId = latest.version + 1
  const nextFilePath = `documents/${documentId}/v${nextVersionId}.pdf`

  await storage.put(nextFilePath, fileBuffer)

  const { version, superseded } = await prisma.$transaction(async (tx) => {
    try {
      const { count } = await tx.documentVersion.updateMany({
        where: { documentId, status: { in: ["queued", "extracting"] } },
        data: {
          status: "superseded",
          heartbeatAt: null,
        },
      })

      const created = await tx.documentVersion.create({
        data: {
          documentId,
          version: nextVersionId,
          status: "queued",
          fileHash: currentFileHash,
          filePath: nextFilePath,
        },
      })

      return { version: created, superseded: count > 0 }
    } catch (e) {
      // handle concurrent uploads
      if (e instanceof PrismaClientKnownRequestError && e.code === "P2002") {
        throw new AppError(
          409,
          "concurrent_upload",
          "Another version was uploaded at the same time, please retry"
        )
      }
      throw e
    }
  })

  await enqueueExtraction(version.id)

  return { document: latest.document, version, superseded }
}

export async function retryLatestVersion(documentId: string) {
  const latest = await prisma.documentVersion.findFirst({
    where: { documentId },
    orderBy: { version: "desc" },
    include: { document: true },
  })
  if (!latest) throw new AppError(404, "not_found", "Document not found")

  // Conditional on "failed" so a concurrent retry, upload or sweep can't be clobbered.
  const { count } = await prisma.documentVersion.updateMany({
    where: { id: latest.id, status: "failed" },
    data: { status: "queued", error: null, heartbeatAt: null },
  })
  if (count === 0) {
    const current = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: latest.id },
      select: { status: true },
    })
    throw new AppError(
      409,
      "not_retryable",
      `Version ${latest.version} is ${current.status}, only failed versions can be retried`
    )
  }

  const version = await prisma.documentVersion.findUniqueOrThrow({
    where: { id: latest.id },
  })
  await enqueueExtraction(version.id)

  return { document: latest.document, version }
}

export async function getVersionFile(
  documentId: string,
  versionNumber: number
) {
  const version = await prisma.documentVersion.findUnique({
    where: { documentId_version: { documentId, version: versionNumber } },
    select: { filePath: true },
  })
  if (!version) throw new AppError(404, "not_found", "Version not found")
  return storage.get(version.filePath)
}
