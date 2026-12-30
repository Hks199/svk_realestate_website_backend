import multer from "multer";
import { ESTIMATOR_LIMITS } from "../constants/index.js";
import { MAX_UPLOAD_BYTES } from "../services/media.service.js";

/**
 * One file per request, held in memory so its real type can be checked from its
 * first bytes before anything touches the disk (see media.service.ts detectType).
 * Per-type limits (images 8 MB, PDFs 20 MB, videos 60 MB) are applied there.
 */
export const singleUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 7 },
}).single("file");

/** The estimator Excel file: one .xlsx up to 5 MB, read from memory and never stored. */
export const workbookUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ESTIMATOR_LIMITS.importBytes, files: 1, fields: 2, fieldSize: 256, parts: 3 },
}).single("file");
