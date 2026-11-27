import { prisma } from "@lomi/db";
import { DocumentFields, normaliseValue, type ReviewValueBody } from "@lomi/shared";
import { AppError } from "../lib/errors";
import { valueInclude } from "./documents.service";

/**
 * Records a review for a value and moves its status, atomically. Only values on
 * the current, extracted version of a document can be reviewed. Re-reviewing is
 * allowed (latest review wins); the full history stays in `Review`.
 */
export async function applyReview(valueId: string, input: ReviewValueBody) {
  return prisma.$transaction(async (tx) => {
    const value = await tx.extractedValue.findUnique({
      where: { id: valueId },
      select: {
        id: true,
        field: true,
        version: {
          select: {
            id: true,
            version: true,
            status: true,
            document: { select: { id: true, type: true } },
          },
        },
      },
    });
    if (!value) throw new AppError(404, "not_found", "Value not found");

    const { version } = value;
    if (version.status !== "extracted") {
      throw new AppError(409, "version_not_reviewable", `Version is ${version.status}`);
    }
    const newer = await tx.documentVersion.count({
      where: { documentId: version.document.id, version: { gt: version.version } },
    });
    if (newer > 0) {
      throw new AppError(409, "version_not_current", "Only the current version can be reviewed");
    }

    const def = DocumentFields[version.document.type].find((d) => d.field === value.field) ?? {
      field: value.field,
      type: "string" as const,
    };
    let correctedValue: string | null = null;
    if (input.action === "corrected") {
      // Store corrections in the same canonical form as extracted values.
      const res = normaliseValue(def, input.correctedValue, { allowBarePercent: true });
      if (!res.ok) {
        throw new AppError(400, "invalid_value", `Could not read "${input.correctedValue}" as ${def.type}: ${res.reason}`);
      }
      correctedValue = res.value;
    }

    await tx.review.create({
      data: {
        valueId,
        action: input.action,
        correctedValue,
        note: input.note ?? null,
      },
    });

    const updated = await tx.extractedValue.update({
      where: { id: valueId },
      data: { status: input.action },
      include: valueInclude,
    });

    // Touch the document so list ordering (updatedAt desc) reflects review activity.
    await tx.document.update({
      where: { id: version.document.id },
      data: { updatedAt: new Date() },
    });

    return { value: updated, documentType: version.document.type };
  });
}
