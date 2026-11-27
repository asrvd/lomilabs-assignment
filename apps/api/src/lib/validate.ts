// src/lib/validate.ts
import type { ZodType } from "zod";
import type { Response } from "express";

export function parseOr400<T>(schema: ZodType<T>, data: unknown, res: Response): T | null {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  res.status(400).json({ error: "invalid_body", message: "Invalid request", issues: r.error.issues });
  return null;
}
