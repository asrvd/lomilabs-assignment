export const EXTRACT_QUEUE = "extract";
export const EXTRACT_JOB = "extract-version";

export type ExtractJob = {
  versionId: string;
};

export const extractJobId = (versionId: string) => `extract:${versionId}`;

export const EXTRACT_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential" as const, delay: 5_000 },
  removeOnComplete: true,
  removeOnFail: true,
};
