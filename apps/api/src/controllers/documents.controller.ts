import {
  CreateDocumentBody,
  type ApiError,
  type UploadResponse,
} from "@lomi/shared"
import type { Request, Response } from "express"
import { parseOr400 } from "../lib/validate"
import { toUploadResponse } from "../mappers/documents"
import * as documentsService from "../services/documents.service"

const DocumentController = {
  createDocument: async (
    req: Request,
    res: Response<UploadResponse | ApiError>
  ) => {
    const body = parseOr400(CreateDocumentBody, req.body, res)
    if (!body) return
    if (!req.file) {
      return res
        .status(400)
        .json({ error: "invalid_file", message: "A PDF file is required" })
    }

    const result = await documentsService.createDocument({
      type: body.type,
      title: body.title ?? req.file.originalname,
      file: req.file.buffer,
    })

    res.status(202).json(toUploadResponse(result))
  },
}

export default DocumentController
