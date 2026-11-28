import { storage } from "@lomi/storage"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { DocumentType } from "./generated/prisma/enums.js"
import { prisma, PrismaClientKnownRequestError } from "./index.js"

type Fixture = {
  id: string
  type: string
  title: string
  versions: { version: number; file: string }[]
}

const FIXTURES_DIR =
  process.env.FIXTURES_DIR ??
  path.resolve(import.meta.dirname, "../../../fixtures")

function isDocumentType(type: string): type is DocumentType {
  return Object.values<string>(DocumentType).includes(type)
}

async function seedDocument(fixture: Fixture) {
  const { type } = fixture
  if (!isDocumentType(type)) {
    throw new Error(`${fixture.id}: unknown document type "${type}"`)
  }
  // Later versions are left out on purpose: they exist to exercise re-extraction.
  const v1 = fixture.versions.find((v) => v.version === 1)
  if (!v1) throw new Error(`${fixture.id}: fixture has no version 1`)

  const file = await readFile(path.join(FIXTURES_DIR, v1.file))
  const filePath = `documents/${fixture.id}/v1.pdf`
  const fileHash = createHash("sha256").update(file).digest("hex")

  // The same file may already be in the db, seeded earlier or uploaded through
  // the UI (titled by file name); it keeps its id but takes the fixture title.
  const existing =
    (await prisma.document.findUnique({
      where: { id: fixture.id },
      select: { id: true, title: true },
    })) ??
    (
      await prisma.documentVersion.findFirst({
        where: { fileHash, version: 1 },
        orderBy: { createdAt: "asc" },
        select: { document: { select: { id: true, title: true } } },
      })
    )?.document
  if (existing) {
    if (existing.title === fixture.title) return "skipped"
    await prisma.document.update({
      where: { id: existing.id },
      data: { title: fixture.title },
    })
    return `retitled ${existing.id}`
  }

  // Uploading before the insert means a crash in between only leaves an
  // orphaned file, which the next run overwrites.
  await storage.put(filePath, file)

  try {
    await prisma.$transaction(async (tx) => {
      await tx.document.create({
        data: { id: fixture.id, type, title: fixture.title },
      })
      await tx.documentVersion.create({
        data: { documentId: fixture.id, version: 1, filePath, fileHash },
      })
    })
  } catch (e) {
    // another seed run inserted it between our check and the insert
    if (e instanceof PrismaClientKnownRequestError && e.code === "P2002") {
      return "skipped"
    }
    throw e
  }
  return "created"
}

async function main() {
  const fixtures: Fixture[] = JSON.parse(
    await readFile(path.join(FIXTURES_DIR, "documents.json"), "utf8")
  )

  for (const fixture of fixtures) {
    const result = await seedDocument(fixture)
    console.log(`seed: ${result} ${fixture.id}`)
  }
}

try {
  await main()
} finally {
  await prisma.$disconnect()
}
