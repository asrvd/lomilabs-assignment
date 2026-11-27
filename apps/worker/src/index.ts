import { prisma, type Prisma } from "@lomi/db"
import {
  DEFAULT_MODEL,
  extractFields,
  LlmError,
  parsePdf,
  renderPrompt,
} from "@lomi/extraction"
import { EXTRACT_QUEUE, type ExtractJob, EXTRACT_JOB_OPTIONS } from "@lomi/shared"
import { storage } from "@lomi/storage"
import { type Job, Queue, UnrecoverableError, Worker } from "bullmq"

import {
  isNotFound,
  missingFile,
  toFailure,
  unreadablePdf,
} from "./failure.js"

const redisUrl = process.env.REDIS_URL
if (!redisUrl) throw new Error("REDIS_URL is not set")

const connection = { url: redisUrl, maxRetriesPerRequest: null }

// Crash recovery timing. A live worker refreshes heartbeatAt every
// HEARTBEAT_MS; a version whose heartbeat is older than STALE_MS is treated as
// abandoned and re-queued by the sweep, which runs every SWEEP_MS. Worst case
// from crash to re-queue is about STALE_MS + SWEEP_MS.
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

async function loadText(version: { id: string; filePath: string; parsedText: string | null }) {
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

    // One ExtractionRun per LLM attempt: opened before the call so a crash
    // mid-call still leaves a row (closed later by the sweep), closed here
    // with the raw response or the error.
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
        // Actual model id the API answered with (may differ from an alias).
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
      await tx.extractedValue.createMany({
        data: extractedFields.values.map((v) => ({ versionId, ...v })),
        skipDuplicates: true,
      })
    })
  } catch (err) {
    const failure = toFailure(err)
    const maxAttempts = job.opts.attempts ?? 1
    const attempt = job.attemptsMade + 1
    const willRetry = failure.retryable && attempt < maxAttempts

    // While a retry is pending the version goes back to "queued" (keeping the
    // last error for context) so the UI doesn't show a failure that isn't final.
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

// Details are logged in processExtraction; this only records the final state.
worker.on("failed", (job, err) => {
  if (job && (err instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1))) {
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
