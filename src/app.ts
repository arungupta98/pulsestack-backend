import { workspaceRouter } from "./routes/workspace.routes.js";
import cors from "cors";
import express, { type Express } from "express";
import { API_ROUTES, APP_CONFIG } from "./constants/index.js";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middlewares/error.middleware.js";
import type { RateLimitOptions } from "./middlewares/rate-limit.middleware.js";
import { createAuthRouter } from "./routes/auth.routes.js";

export interface AppOptions {
  corsOrigin?: string;
  rateLimit?: RateLimitOptions;
  trustProxy?: boolean | number | string;
}

function parseTrustProxy(
  rawValue: string | undefined
): boolean | number | string {
  if (!rawValue || rawValue.trim() === "") {
    return false;
  }

  const trimmed = rawValue.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;

  const numeric = Number(trimmed);
  if (Number.isInteger(numeric) && numeric >= 0) {
    return numeric;
  }

  return trimmed;
}

/**
 * Creates and configures the Express application instance.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const corsOrigin =
    options.corsOrigin ??
    (process.env.CORS_ORIGIN || APP_CONFIG.DEFAULT_CORS_ORIGIN);
  const trustProxy =
    options.trustProxy ?? parseTrustProxy(process.env.TRUST_PROXY);

  app.set("trust proxy", trustProxy);
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(express.json({ limit: APP_CONFIG.JSON_BODY_LIMIT }));

  app.get(API_ROUTES.ROOT, (_req, res) => {
    res.json({
      data: {
        service: APP_CONFIG.SERVICE_NAME,
        status: APP_CONFIG.STATUS_RUNNING,
      },
    });
  });

  app.get(API_ROUTES.HEALTH_LIVE, (_req, res) => {
    res.json({
      data: {
        status: APP_CONFIG.HEALTH_OK,
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use(API_ROUTES.AUTH_BASE, createAuthRouter(corsOrigin, options.rateLimit));

  app.use(API_ROUTES.WORKSPACES, workspaceRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
