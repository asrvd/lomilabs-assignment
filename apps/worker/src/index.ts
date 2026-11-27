import { EXTRACT_QUEUE, type ExtractJob } from "@lomi/shared"
import { Worker } from "bullmq"

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379"

const worker = new Worker<ExtractJob>(
  EXTRACT_QUEUE,
  async (job) => {
    console.log(`received job ${job.id}`)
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
