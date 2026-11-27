-- AlterTable
ALTER TABLE "ExtractedValue" ADD COLUMN     "evidenceChanged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "evidenceContext" TEXT;

-- AlterTable
ALTER TABLE "ExtractionRun" ADD COLUMN     "promptVersion" TEXT;
