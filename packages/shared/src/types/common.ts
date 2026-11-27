export type ApiError = {
  error: string;    // machine-readable code, e.g. "invalid_body"
  message: string;  // human-readable
  issues?: unknown[];
};

export type Progress = {
  pending: number;
  approved: number;
  corrected: number;
  carried_over: number;
  total: number;
};
