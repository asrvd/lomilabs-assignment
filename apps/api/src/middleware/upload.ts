import type { RequestHandler } from "express"
import multer from "multer"

const MAX_PDF_BYTES = 10 * 1024 * 1024

export const uploadPdf: RequestHandler = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype === "application/pdf"),
}).single("file")
