import type { Request, Response } from "express";
import { startSession, rotateSession, revokeSession } from "../services/session.service.js";
import {
  AUTH_CONFIG,
  APP_CONFIG,
  API_ROUTES,
  ERROR_CODES,
  HTTP_HEADERS,
  MESSAGES,
} from "../constants/index.js";
import { loginUser, registerUser } from "../services/auth.service.js";
import { AppError } from "../utils/app-error.js";
import { asyncHandler } from "../utils/async-handler.js";
import type { LoginInput, RegisterInput } from "../validators/auth.validator.js";

/**
 * Handles `POST /api/v1/auth/register`.
 */
export const register = asyncHandler(async (req: Request, res: Response) => {
  const user = await registerUser(req.body as RegisterInput);

  res.status(201).json({
    success: true,
    message: MESSAGES.AUTH.USER_REGISTERED,
    data: {
      user,
    },
  });
});

/**
 * Handles `POST /api/v1/auth/login`.
 */
export const login = asyncHandler(async (req: Request, res: Response) => {
  const session = await loginUser(req.body as LoginInput);

  setRefreshCookie(res, await startSession(session.user.id));
  res.status(200).json({
    success: true,
    message: MESSAGES.AUTH.SIGNED_IN,
    data: session,
  });
});

const cookieName = AUTH_CONFIG.COOKIE;
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === APP_CONFIG.PRODUCTION,
  sameSite: AUTH_CONFIG.SAME_SITE,
  path: API_ROUTES.AUTH_BASE,
});

function setRefreshCookie(res: Response, cookie: { value: string; expires: Date }) {
  res.set(HTTP_HEADERS.CACHE_CONTROL, HTTP_HEADERS.NO_STORE);
  res.cookie(cookieName, cookie.value, { ...cookieOptions(), expires: cookie.expires });
}

function getRefreshCookie(req: Request) {
  const entry = req.headers.cookie
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + "="));
  const value = entry?.slice(cookieName.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export const refresh = asyncHandler(async (req, res) => {
  const { cookie, data } = await rotateSession(getRefreshCookie(req));
  setRefreshCookie(res, cookie);
  res.json({ success: true, message: MESSAGES.AUTH.REFRESHED, data });
});

export const logout = asyncHandler(async (req, res) => {
  const value = getRefreshCookie(req);
  if (value) await revokeSession(value);
  res.clearCookie(cookieName, cookieOptions());
  res.status(204).end();
});

/**
 * Handles `GET /api/v1/auth/me`.
 * Reuses the user already loaded by `authenticate` middleware without redundant DB queries.
 */
export const getCurrentUser = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(MESSAGES.AUTH.AUTH_REQUIRED, 401, undefined, ERROR_CODES.AUTH_TOKEN_MISSING);
  }

  res.setHeader(HTTP_HEADERS.CACHE_CONTROL, HTTP_HEADERS.NO_STORE);
  res.status(200).json({
    success: true,
    message: MESSAGES.AUTH.USER_FETCHED,
    data: {
      user: req.user,
    },
  });
});
