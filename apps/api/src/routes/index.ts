import type { Router } from "express"
import express from "express"

import DocumentController from "../controllers/documents.controller"
import HealthController from "../controllers/health.controller"

import { uploadPdf } from "../middleware/upload"

const router = express.Router() as Router

router.get("/health", HealthController)

// document routes
router.post("/documents", uploadPdf, DocumentController.createDocument)

export default router
