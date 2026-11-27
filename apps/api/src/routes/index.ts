import type { Router } from "express"
import express from "express"

import DocumentController from "../controllers/documents.controller"
import HealthController from "../controllers/health.controller"

import { uploadPdf } from "../middleware/upload"

const router = express.Router() as Router

router.get("/health", HealthController)

// document routes
router.get("/documents", DocumentController.listDocuments)
router.post("/documents", uploadPdf, DocumentController.createDocument)
router.get("/documents/:id", DocumentController.getDocument)
router.get("/documents/:id/progress", DocumentController.getDocumentProgress)
router.get(
  "/documents/:id/versions/:version",
  DocumentController.getDocumentVersion
)

export default router
