import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { MESSAGES } from "../constants/index.js";
import type { ValidationErrorDetail } from "../utils/app-error.js";

export interface ValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

type RequestPart = keyof ValidationSchemas;
const REQUEST_PARTS: readonly RequestPart[] = ["body", "params", "query"];

/**
 * Creates a reusable Express middleware that validates `req.body`, `req.params`,
 * and/or `req.query` against the provided Zod schemas.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, res, next) => {
    const errors: ValidationErrorDetail[] = [];
    const parsedValues: Partial<Record<RequestPart, unknown>> = {};

    for (const part of REQUEST_PARTS) {
      const schema = schemas[part];
      if (!schema) continue;

      const rawInput = part === "body" ? (req.body ?? {}) : req[part];
      const result = schema.safeParse(rawInput);

      if (!result.success) {
        for (const issue of result.error.issues) {
          if (
            issue.code === "unrecognized_keys" &&
            "keys" in issue &&
            Array.isArray(issue.keys)
          ) {
            for (const key of issue.keys) {
              const fieldPath =
                issue.path.length > 0
                  ? `${issue.path.join(".")}.${String(key)}`
                  : String(key);
              errors.push({
                field: fieldPath,
                message: MESSAGES.VALIDATION.unexpectedField(String(key)),
              });
            }
            continue;
          }

          errors.push({
            field: issue.path.length > 0 ? issue.path.join(".") : part,
            message: issue.message,
          });
        }
      } else {
        parsedValues[part] = result.data;
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: MESSAGES.VALIDATION.FAILED,
        errors,
      });
      return;
    }

    for (const part of REQUEST_PARTS) {
      if (parsedValues[part] !== undefined) {
        (req as unknown as Record<RequestPart, unknown>)[part] =
          parsedValues[part];
      }
    }

    next();
  };
}
