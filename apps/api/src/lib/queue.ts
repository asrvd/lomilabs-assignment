import { Queue } from "bullmq"
import {
  EXTRACT_QUEUE,
  type ExtractJob,
  EXTRACT_JOB_OPTIONS,
} from "@lomi/shared"

const extractQueue = new Queue<ExtractJob>(EXTRACT_QUEUE, {
  connection: { url: process.env.REDIS_URL, enableOfflineQueue: false },
})

export async function enqueueExtraction(versionId: string) {
  try {
    await extractQueue.add(
      "extract",
      { versionId },
      { jobId: versionId, ...EXTRACT_JOB_OPTIONS }
    )
  } catch (err) {
    console.warn("enqueue failed; sweeper will recover", { versionId, err })
  }
}
