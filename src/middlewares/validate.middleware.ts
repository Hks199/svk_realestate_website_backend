import type { NextFunction, Request, Response } from "express";
import type { ObjectSchema } from "joi";
import { ApiError } from "../utils/ApiError.js";
import { setQuery } from "./sanitize.middleware.js";

export interface RequestSchemas {
  body?: ObjectSchema;
  query?: ObjectSchema;
  params?: ObjectSchema;
}

/**
 * Validates and NORMALISES the request with Joi: unknown keys are stripped,
 * types are converted (e.g. "2" → 2) and defaults are applied, so controllers
 * only ever see clean, typed input.
 */
export const validate =
  (schemas: RequestSchemas) => (req: Request, _res: Response, next: NextFunction) => {
    const details: { location: string; field: string; message: string }[] = [];

    for (const location of ["params", "query", "body"] as const) {
      const schema = schemas[location];
      if (!schema) continue;
      const { value, error } = schema.validate(req[location] ?? {}, {
        abortEarly: false,
        stripUnknown: true,
        convert: true,
        errors: { wrap: { label: false } },
      });
      if (error) {
        for (const d of error.details) {
          details.push({ location, field: d.path.join("."), message: d.message });
        }
        continue;
      }
      if (location === "query") setQuery(req, value);
      else req[location] = value;
    }

    if (details.length) return next(ApiError.validation(details));
    next();
  };
