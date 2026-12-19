import mongoose from "mongoose";
import { ERROR_CODES, HTTP_HEADERS, MESSAGES } from "../constants/index.js";
import { User, toPublicUserDto, type PublicUserDto } from "../models/user.model.js";
import { AppError } from "../utils/app-error.js";
import { asyncHandler } from "../utils/async-handler.js";
import { verifyAccessToken } from "../utils/jwt.js";

export type AuthenticatedUser = PublicUserDto;

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Reusable authentication middleware.
 * Extracts and verifies the Bearer access token (HS256), rejects refresh tokens,
 * loads the current user from MongoDB, and attaches safe public fields to `req.user`.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith(HTTP_HEADERS.BEARER_PREFIX)) {
    throw new AppError(
      MESSAGES.AUTH.AUTH_REQUIRED,
      401,
      undefined,
      ERROR_CODES.AUTH_TOKEN_MISSING
    );
  }

  const token = authHeader.slice(HTTP_HEADERS.BEARER_PREFIX.length).trim();
  if (!token) {
    throw new AppError(
      MESSAGES.AUTH.AUTH_REQUIRED,
      401,
      undefined,
      ERROR_CODES.AUTH_TOKEN_MISSING
    );
  }

  const payload = verifyAccessToken(token);

  if (!mongoose.isValidObjectId(payload.sub)) {
    throw new AppError(
      MESSAGES.AUTH.TOKEN_INVALID,
      401,
      undefined,
      ERROR_CODES.AUTH_TOKEN_INVALID
    );
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new AppError(
      MESSAGES.AUTH.AUTH_REQUIRED,
      401,
      undefined,
      ERROR_CODES.AUTH_USER_NOT_FOUND
    );
  }

  req.user = toPublicUserDto(user);
  next();
});
