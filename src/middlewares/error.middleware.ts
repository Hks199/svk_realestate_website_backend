import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ApiError } from "../utils/ApiError.js";

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl.split("?")[0]} not found`));
}

/** Maps every known error type to a clean JSON response. Internal details never leak in production. */
function normalize(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") return new ApiError(413, "File is too large", "PAYLOAD_TOO_LARGE");
    return ApiError.badRequest(err.code === "LIMIT_UNEXPECTED_FILE" ? 'Send one file in the "file" field' : err.message);
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return ApiError.validation(details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return ApiError.badRequest(`Invalid value for ${err.path}`);
  }
  if (typeof err === "object" && err && (err as { code?: number }).code === 11000) {
    const fields = Object.keys((err as { keyValue?: object }).keyValue ?? {});
    return ApiError.conflict(`${fields.join(", ") || "Value"} already exists`, { fields });
  }
  // body-parser errors (malformed JSON, payload too large)
  const e = err as { type?: string; message?: string };
  if (e?.type === "entity.parse.failed") return ApiError.badRequest("Malformed JSON body");
  if (e?.type === "entity.too.large") return new ApiError(413, "Request body is too large", "PAYLOAD_TOO_LARGE");
  if (e?.message === "Not allowed by CORS") return ApiError.forbidden("Origin not allowed");

  return new ApiError(500, "Something went wrong. Please try again later.", "INTERNAL_ERROR");
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const apiError = normalize(err);

  if (apiError.statusCode >= 500) {
    (req.log ?? logger).error({ err }, "Unhandled error");
  } else {
    (req.log ?? logger).warn({ code: apiError.code, status: apiError.statusCode }, apiError.message);
  }

  res.status(apiError.statusCode).json({
    success: false,
    error: {
      code: apiError.code,
      message: apiError.message,
      ...(apiError.details ? { details: apiError.details } : {}),
      requestId: req.id,
      ...(!env.isProd && apiError.statusCode >= 500 && err instanceof Error ? { stack: err.stack } : {}),
    },
  });
}
