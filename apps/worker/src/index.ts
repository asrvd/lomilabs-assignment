import { EXTRACT_QUEUE, type ExtractJob } from "@lomi/shared"
import { Worker } from "bullmq"
import { prisma } from "@lomi/db"

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379"

const worker = new Worker<ExtractJob>(
  EXTRACT_QUEUE,
  async (job) => {
    console.log(`received job ${job.id}`)

    const { versionId } = job.data

    const claimed = await prisma.documentVersion.updateMany({
      where: { id: versionId, status: { in: ["queued", "failed"] } },
      data: {
        status: "extracting",
        heartbeatAt: new Date(),
        attempts: { increment: 1 },
        error: null,
      },
    });

    if (claimed.count === 0) return;

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { document: true },
    });






  },
  {
    connection: { url: redisUrl, maxRetriesPerRequest: null, concurrency: 2 },
  }
)

worker.on("ready", () => {
  console.log(`worker listening on queue "${EXTRACT_QUEUE}"`)
})

worker.on("error", (err) => {
  console.error("worker error", err)
})

worker.on("failed", (job, err) => {
  console.error("job failed", job?.id, err)
})

async function shutdown(signal: string) {
  console.log(`worker received ${signal}, shutting down`)
  setTimeout(() => process.exit(1), 8_000).unref()
  await worker.close()
  process.exit(0)
}

process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))
