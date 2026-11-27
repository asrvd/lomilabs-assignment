export const EXTRACT_QUEUE = "extract";
export const EXTRACT_JOB = "extract-version";

export type ExtractJob = {
  versionId: string;
};

export const extractJobId = (versionId: string) => `extract:${versionId}`;
