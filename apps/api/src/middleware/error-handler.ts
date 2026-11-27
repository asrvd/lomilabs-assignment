import type { ErrorRequestHandler, RequestHandler } from "express";
import { MulterError } from "multer";
import { AppError } from "../lib/errors";

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "not_found", message: "Route not found" });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }

  if (err instanceof MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "file_too_large", message: "Max file size is 10 MB" });
    }
    return res.status(400).json({ error: "invalid_upload", message: err.message });
  }

  console.error(err);
  res.status(500).json({ error: "internal_error", message: "Something went wrong" });
};
