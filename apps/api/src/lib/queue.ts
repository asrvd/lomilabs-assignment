import { Queue } from "bullmq";
import { EXTRACT_QUEUE, type ExtractJob } from "@lomi/shared";

const extractQueue = new Queue<ExtractJob>(EXTRACT_QUEUE, {
  connection: { url: process.env.REDIS_URL },
});

export async function enqueueExtraction(versionId: string) {
  try {
    await extractQueue.add("extract", { versionId }, { jobId: versionId });
  } catch (err) {
    console.warn("enqueue failed; sweeper will recover", { versionId, err });
  }
}
