import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@lomi/db";
import type { DocumentType } from "@lomi/shared";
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
