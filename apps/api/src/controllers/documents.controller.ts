import {
  CreateDocumentBody,
  IdParams,
  VersionParams,
  type ApiError,
  type DocumentDetail,
  type DocumentListItem,
  type DocumentVersionDetail,
  type Progress,
  type UploadResponse,
} from "@lomi/shared"
import type { Request, Response } from "express"
import { parseOr400 } from "../lib/validate"
import {
  toDocumentDetail,
  toDocumentListItem,
  toDocumentVersionDetail,
  toProgress,
  toUploadResponse,
} from "../mappers/documents"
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

  listDocuments: async (_req: Request, res: Response<DocumentListItem[]>) => {
    const rows = await documentsService.listDocuments()
    res.json(rows.map(toDocumentListItem))
  },

  getDocument: async (
    req: Request,
    res: Response<DocumentDetail | ApiError>
  ) => {
    const params = parseOr400(IdParams, req.params, res, "invalid_params")
    if (!params) return
    const result = await documentsService.getDocumentAtVersion(params.id)
    res.json(toDocumentDetail(result))
  },

  getDocumentProgress: async (
    req: Request,
    res: Response<Progress | ApiError>
  ) => {
    const params = parseOr400(IdParams, req.params, res, "invalid_params")
    if (!params) return
    const counts = await documentsService.getDocumentProgress(params.id)
    res.json(toProgress(counts))
  },

  getDocumentVersion: async (
    req: Request,
    res: Response<DocumentVersionDetail | ApiError>
  ) => {
    const params = parseOr400(VersionParams, req.params, res, "invalid_params")
    if (!params) return
    const result = await documentsService.getDocumentAtVersion(
      params.id,
      params.version
    )
    res.json(toDocumentVersionDetail(result))
  },

  getVersionFile: async (req: Request, res: Response<Buffer | ApiError>) => {
    const params = parseOr400(VersionParams, req.params, res, "invalid_params")
    if (!params) return
    const file = await documentsService.getVersionFile(
      params.id,
      params.version
    )
    res.type("application/pdf").setHeader("Content-Disposition", "inline")
    res.send(file)
  },

  retryDocument: async (
    req: Request,
    res: Response<UploadResponse | ApiError>
  ) => {
    const params = parseOr400(IdParams, req.params, res, "invalid_params")
    if (!params) return
    const result = await documentsService.retryLatestVersion(params.id)
    res.status(202).json(toUploadResponse(result))
  },

  createDocumentVersion: async (
    req: Request,
    res: Response<UploadResponse | ApiError>
  ) => {
    const params = parseOr400(IdParams, req.params, res)
    if (!params) return

    if (!req.file) {
      res.status(400).json({ error: "no_file", message: "no file uploaded" })
      return
    }

    const result = await documentsService.createVersion(
      params.id,
      req.file.buffer
    )
    res.status(202).json(toUploadResponse(result))
  },
}

export default DocumentController
