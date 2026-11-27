import type { ZodType } from "zod";
import type { Response } from "express";

export function parseOr400<T>(
  schema: ZodType<T, unknown>,
  data: unknown,
  res: Response,
  code = "invalid_body",
): T | null {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  res.status(400).json({ error: code, message: "Invalid request", issues: r.error.issues });
  return null;
}
