import { randomUUID } from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { AUTH_CONFIG, ERROR_CODES, MESSAGES } from "../constants/index.js";
import { AppError } from "./app-error.js";

export interface AccessTokenPayload extends JwtPayload {
  sub: string;
  email: string;
  tokenType: typeof AUTH_CONFIG.TOKEN_TYPE_ACCESS;
}

/**
 * Reads the JWT signing secret from environment variables, failing fast if unset.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === "") {
    throw new Error(MESSAGES.SYSTEM.JWT_SECRET_REQUIRED);
  }
  return secret;
}

/**
 * Signs a short-lived/configured HS256 access JWT for an authenticated user.
 */
export function signAccessToken(userId: string, email: string): string {
  const expiresIn = (process.env.JWT_EXPIRES_IN ||
    AUTH_CONFIG.DEFAULT_JWT_EXPIRES_IN) as SignOptions["expiresIn"];

  return jwt.sign(
    {
      sub: userId,
      email,
      tokenType: AUTH_CONFIG.TOKEN_TYPE_ACCESS,
    },
    getJwtSecret(),
    {
      algorithm: AUTH_CONFIG.JWT_SIGNING_ALGORITHM,
      jwtid: randomUUID(),
      expiresIn,
    }
  );
}

/**
 * Verifies an access token signature, algorithm (`HS256`), expiration, and token type.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  let decoded: string | JwtPayload;

  try {
    decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: [AUTH_CONFIG.JWT_SIGNING_ALGORITHM],
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError(
        MESSAGES.AUTH.TOKEN_EXPIRED,
        401,
        undefined,
        ERROR_CODES.AUTH_TOKEN_EXPIRED
      );
    }
    if (error instanceof jwt.JsonWebTokenError) {
      throw new AppError(
        MESSAGES.AUTH.TOKEN_INVALID,
        401,
        undefined,
        ERROR_CODES.AUTH_TOKEN_INVALID
      );
    }
    throw error;
  }

  if (typeof decoded !== "object" || decoded === null) {
    throw new AppError(
      MESSAGES.AUTH.TOKEN_INVALID,
      401,
      undefined,
      ERROR_CODES.AUTH_TOKEN_INVALID
    );
  }

  if (
    decoded.tokenType === AUTH_CONFIG.TOKEN_TYPE_REFRESH ||
    decoded.type === AUTH_CONFIG.TOKEN_TYPE_REFRESH
  ) {
    throw new AppError(
      MESSAGES.AUTH.REFRESH_TOKEN_FORBIDDEN,
      401,
      undefined,
      ERROR_CODES.AUTH_INVALID_TOKEN_TYPE
    );
  }

  if (
    decoded.tokenType !== AUTH_CONFIG.TOKEN_TYPE_ACCESS ||
    typeof decoded.sub !== "string" ||
    typeof decoded.email !== "string"
  ) {
    throw new AppError(
      MESSAGES.AUTH.TOKEN_INVALID,
      401,
      undefined,
      ERROR_CODES.AUTH_TOKEN_INVALID
    );
  }

  return decoded as AccessTokenPayload;
}
