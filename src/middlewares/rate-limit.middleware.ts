import { rateLimit } from "express-rate-limit";
import type { RequestHandler } from "express";
import { APP_CONFIG, MESSAGES } from "../constants/index.js";

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
}

/**
 * Rate limiter for authentication requests to mitigate automated abuse.
 */
export function createAuthRateLimiter(
  options: RateLimitOptions = {}
): RequestHandler {
  const windowMs =
    options.windowMs ??
    (Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) ||
      APP_CONFIG.DEFAULT_RATE_LIMIT_WINDOW_MS);
  const max =
    options.max ??
    (Number(process.env.AUTH_RATE_LIMIT_MAX) ||
      APP_CONFIG.DEFAULT_RATE_LIMIT_MAX);

  return rateLimit({
    windowMs,
    max,
    standardHeaders: APP_CONFIG.RATE_LIMIT_STANDARD_HEADERS,
    legacyHeaders: false,
    message: {
      success: false,
      message: MESSAGES.AUTH.RATE_LIMIT_EXCEEDED,
    },
  });
}
