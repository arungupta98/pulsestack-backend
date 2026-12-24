import { Router } from "express";
import { HTTP_HEADERS, MESSAGES, API_ROUTES } from "../constants/index.js";
import { getCurrentUser, login, refresh, logout, register } from "../controllers/auth.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { createAuthRateLimiter, type RateLimitOptions } from "../middlewares/rate-limit.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { loginSchema, registerSchema } from "../validators/auth.validator.js";

/**
 * Builds the authentication router (`/api/v1/auth`).
 */
export function createAuthRouter(corsOrigin: string, rateLimitOptions?: RateLimitOptions): Router {
  const router = Router();
  const authRateLimiter = createAuthRateLimiter(rateLimitOptions);

  router.post(API_ROUTES.AUTH_REGISTER, authRateLimiter, validate({ body: registerSchema }), register);

  router.post(API_ROUTES.AUTH_LOGIN, authRateLimiter, validate({ body: loginSchema }), login);

  router.use([API_ROUTES.AUTH_REFRESH, API_ROUTES.AUTH_LOGOUT], (req, res, next) => {
    res.set(HTTP_HEADERS.CACHE_CONTROL, HTTP_HEADERS.NO_STORE);
    const origin = req.get(HTTP_HEADERS.ORIGIN);
    if (origin ? origin !== corsOrigin : req.get(HTTP_HEADERS.CLIENT) !== HTTP_HEADERS.CLIENT_VALUE) {
      res.status(403).json({ success: false, message: MESSAGES.AUTH.UNTRUSTED_ORIGIN });
      return;
    }
    next();
  });

  router.post(API_ROUTES.AUTH_REFRESH, createAuthRateLimiter(rateLimitOptions), refresh);
  router.post(API_ROUTES.AUTH_LOGOUT, logout);
  router.get(API_ROUTES.AUTH_ME, authenticate, getCurrentUser);

  return router;
}
