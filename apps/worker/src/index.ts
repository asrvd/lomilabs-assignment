import { prisma, type Prisma } from "@lomi/db"
import {
  DEFAULT_MODEL,
  extractFields,
  isUnchanged,
  LlmError,
  parsePdf,
  renderPrompt,
} from "@lomi/extraction"
import {
  EXTRACT_JOB_OPTIONS,
  EXTRACT_QUEUE,
  type ExtractJob,
} from "@lomi/shared"
import { storage } from "@lomi/storage"
import { type Job, Queue, UnrecoverableError, Worker } from "bullmq"

import { isNotFound, missingFile, toFailure, unreadablePdf } from "./failure"

const redisUrl = process.env.REDIS_URL
if (!redisUrl) throw new Error("REDIS_URL is not set")

const connection = { url: redisUrl, maxRetriesPerRequest: null }

const HEARTBEAT_MS = 5_000
const STALE_MS = 20_000
const SWEEP_MS = 10_000
// BullMQ's own job lock: a crashed worker's job is detected as stalled and
// put back on the queue after the lock expires (checked every STALLED_MS).
const LOCK_MS = 15_000
const STALLED_MS = 10_000

const ORPHANED_RUN_ERROR =
  "Worker stopped before this run finished (crashed or restarted); the version was re-queued."

const queue = new Queue<ExtractJob>(EXTRACT_QUEUE, { connection })

function enqueue(versionId: string) {
  return queue.add(
    "extract",
    { versionId },
    {
      jobId: versionId,
      ...EXTRACT_JOB_OPTIONS,
    }
  )
}

function startHeartbeat(versionId: string) {
  const timer = setInterval(() => {
    prisma.documentVersion
      .updateMany({
        where: { id: versionId, status: "extracting" },
        data: { heartbeatAt: new Date() },
      })
      .catch((err) => console.warn("heartbeat failed", versionId, err))
  }, HEARTBEAT_MS)

  return () => clearInterval(timer)
}

async function carryOver(
  tx: Prisma.TransactionClient,
  version: { documentId: string; version: number },
  newValues: {
    id: string
    field: string
    value: string | null
    evidence: string | null
    evidenceContext: string | null
  }[]
) {
  const prev = await tx.documentVersion.findFirst({
    where: {
      documentId: version.documentId,
      version: { lt: version.version },
      status: "extracted",
    },
    orderBy: { version: "desc" },
    include: {
      values: {
        include: { reviews: { orderBy: { createdAt: "desc" }, take: 1 } },
      },
    },
  })
  if (!prev) return

  const prevByField = new Map(prev.values.map((v) => [v.field, v]))

  for (const next of newValues) {
    const old = prevByField.get(next.field)
    if (!old) continue

    const unchanged = isUnchanged(old, next)
    const review = old.reviews[0]
    const carry = unchanged && review !== undefined

    await tx.extractedValue.update({
      where: { id: next.id },
      data: {
        previousValueId: old.id,
        evidenceChanged: !unchanged,
        ...(carry && { status: "carried_over" }),
      },
    })

    if (carry) {
      await tx.review.create({
        data: {
          valueId: next.id,
          action: review.action,
          correctedValue: review.correctedValue,
          note: review.note,
          carriedFromReviewId: review.id,
        },
      })
    }
  }
}

async function loadText(version: {
  id: string
  filePath: string
  parsedText: string | null
}) {
  if (version.parsedText) return version.parsedText

  let file: Buffer
  try {
    file = await storage.get(version.filePath)
  } catch (err) {
    throw isNotFound(err) ? missingFile(err) : err
  }

  let parsedText: string
  try {
    parsedText = await parsePdf(file)
  } catch (err) {
    throw unreadablePdf(err)
  }

  await prisma.documentVersion.update({
    where: { id: version.id },
    data: { parsedText },
  })
  return parsedText
}

async function processExtraction(job: Job<ExtractJob>) {
  const { versionId } = job.data
  const claimed = await prisma.documentVersion.updateMany({
    where: { id: versionId, status: { in: ["queued", "failed"] } },
    data: {
      status: "extracting",
      heartbeatAt: new Date(),
      attempts: { increment: 1 },
      error: null,
    },
  })

  if (claimed.count === 0) return

  const stopHeartbeat = startHeartbeat(versionId)

  try {
    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { document: true },
    })

    const parsedText = await loadText(version)

    const model = DEFAULT_MODEL
    const run = await prisma.extractionRun.create({
      data: {
        versionId,
        model,
        prompt: renderPrompt(version.document.type, parsedText),
      },
      select: { id: true },
    })

    let extractedFields: Awaited<ReturnType<typeof extractFields>>
    try {
      extractedFields = await extractFields(version.document.type, parsedText, {
        model,
      })
    } catch (err) {
      await prisma.extractionRun
        .update({
          where: { id: run.id },
          data: {
            error: toFailure(err).detail,
            rawResponse:
              err instanceof LlmError && err.rawResponse !== undefined
                ? (err.rawResponse as Prisma.InputJsonValue)
                : undefined,
            finishedAt: new Date(),
          },
        })
        .catch((e) => console.warn("extractionRun update failed", run.id, e))
      throw err
    }

    await prisma.extractionRun.update({
      where: { id: run.id },
      data: {
        model: extractedFields.model,
        rawResponse: extractedFields.rawResponse as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    })

    await prisma.$transaction(async (tx) => {
      const done = await tx.documentVersion.updateMany({
        where: { id: versionId, status: "extracting" },
        data: { status: "extracted", heartbeatAt: null },
      })

      if (done.count === 0) return // superseded

      const created = await tx.extractedValue.createManyAndReturn({
        data: extractedFields.values.map((v) => ({ versionId, ...v })),
        skipDuplicates: true,
      })

      await carryOver(tx, version, created)
    })
  } catch (err) {
    const failure = toFailure(err)
    const maxAttempts = job.opts.attempts ?? 1
    const attempt = job.attemptsMade + 1
    const willRetry = failure.retryable && attempt < maxAttempts

    await prisma.documentVersion.updateMany({
      where: { id: versionId, status: "extracting" },
      data: {
        status: willRetry ? "queued" : "failed",
        error: failure.message,
        heartbeatAt: null,
      },
    })

    console.error(
      `extraction ${versionId} attempt ${attempt}/${maxAttempts} failed` +
        ` (${willRetry ? "will retry" : failure.retryable ? "out of attempts" : "not retryable"}): ` +
        failure.detail
    )

    // UnrecoverableError makes BullMQ skip the remaining attempts.
    if (!failure.retryable) throw new UnrecoverableError(failure.message)
    throw failure
  } finally {
    stopHeartbeat()
  }
}

async function sweep() {
  const cutoff = new Date(Date.now() - STALE_MS)

  // Re-queue abandoned versions and close the runs their dead worker left
  // open, in one transaction so a run is only closed for a version we reset.
  const reset = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "DocumentVersion"
      SET status = 'queued', "heartbeatAt" = NULL, "updatedAt" = now()
      WHERE status = 'extracting' AND "heartbeatAt" < ${cutoff}
      RETURNING id`
    const ids = rows.map((r) => r.id)
    if (ids.length === 0) return { versions: 0, runs: 0 }

    const runs = await tx.extractionRun.updateMany({
      where: { versionId: { in: ids }, finishedAt: null },
      data: { finishedAt: new Date(), error: ORPHANED_RUN_ERROR },
    })
    return { versions: ids.length, runs: runs.count }
  })

  const queued = await prisma.documentVersion.findMany({
    where: { status: "queued" },
    select: { id: true },
  })
  for (const { id } of queued) await enqueue(id)

  if (reset.versions || queued.length) {
    console.log(
      `sweep: reset ${reset.versions} stale (closed ${reset.runs} orphaned runs), ensured ${queued.length} queued`
    )
  }
}

const worker = new Worker<ExtractJob>(EXTRACT_QUEUE, processExtraction, {
  connection,
  concurrency: 2,
  lockDuration: LOCK_MS,
  stalledInterval: STALLED_MS,
})

worker.on("ready", () => {
  console.log(`worker listening on queue "${EXTRACT_QUEUE}"`)
})

worker.on("error", (err) => {
  console.error("worker error", err)
})

worker.on("failed", (job, err) => {
  if (
    job &&
    (err instanceof UnrecoverableError ||
      job.attemptsMade >= (job.opts.attempts ?? 1))
  ) {
    console.error(`job ${job.id} gave up: ${err.message}`)
  }
})

await sweep()
const sweepTimer = setInterval(
  () => sweep().catch((e) => console.error("sweep failed", e)),
  SWEEP_MS
)

async function shutdown(signal: string) {
  console.log(`worker received ${signal}, shutting down`)
  setTimeout(() => process.exit(1), 8_000).unref()
  clearInterval(sweepTimer)
  await worker.close()
  await queue.close()
  await prisma.$disconnect()
  process.exit(0)
}

process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))
