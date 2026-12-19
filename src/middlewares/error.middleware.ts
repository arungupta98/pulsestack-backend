import type { ErrorRequestHandler, RequestHandler } from "express";
import { MESSAGES } from "../constants/index.js";
import { AppError } from "../utils/app-error.js";

/**
 * Checks whether an error is a MongoDB duplicate-key error (code 11000).
 */
export function isMongoDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === 11000) {
    return true;
  }

  if (typeof record.cause === "object" && record.cause !== null) {
    return (record.cause as { code?: unknown }).code === 11000;
  }

  return false;
}

function isMalformedJsonError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    "status" in error &&
    (error as { status?: unknown }).status === 400 &&
    "body" in error
  );
}

function isPayloadTooLargeError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as { status?: unknown; type?: unknown };
  return record.status === 413 || record.type === "entity.too.large";
}

/**
 * Fallback middleware for unmatched routes.
 */
export const notFoundMiddleware: RequestHandler = (_req, res) => {
  res.status(404).json({
    success: false,
    message: MESSAGES.SYSTEM.ROUTE_NOT_FOUND,
  });
};

/**
 * Centralized Express error-handling middleware.
 * Never logs request bodies/passwords or exposes internal stack traces to clients.
 */
export const errorMiddleware: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    const payload: {
      success: false;
      code?: string;
      message: string;
      errors?: typeof err.errors;
    } = {
      success: false,
      message: err.message,
    };

    if (err.code) {
      payload.code = err.code;
    }

    if (err.errors && err.errors.length > 0) {
      payload.errors = err.errors;
    }

    res.status(err.statusCode).json(payload);
    return;
  }

  if (isMongoDuplicateKeyError(err)) {
    res.status(409).json({
      success: false,
      message: MESSAGES.AUTH.EMAIL_ALREADY_REGISTERED,
    });
    return;
  }

  if (isMalformedJsonError(err)) {
    res.status(400).json({
      success: false,
      message: MESSAGES.SYSTEM.INVALID_JSON,
    });
    return;
  }

  if (isPayloadTooLargeError(err)) {
    res.status(413).json({
      success: false,
      message: MESSAGES.SYSTEM.PAYLOAD_TOO_LARGE,
    });
    return;
  }

  // Log only safe error metadata; never log request payloads or credentials.
  const safeName = err instanceof Error ? err.name : "UnknownError";
  const safeMessage =
    err instanceof Error ? err.message : "An unexpected error occurred";
  if (process.env.NODE_ENV === "production") {
    console.error(`[Error] ${safeName}: ${safeMessage}`);
  } else {
    console.error(`[Error] ${safeName}: ${safeMessage}`, err);
  }

  res.status(500).json({
    success: false,
    message: MESSAGES.SYSTEM.INTERNAL_SERVER_ERROR,
  });
};
