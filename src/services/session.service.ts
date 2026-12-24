import { RETURN_UPDATED } from "../constants/database.js";
import { createHash, randomBytes } from "node:crypto";
import { AUTH_CONFIG, MESSAGES } from "../constants/index.js";
import { Session } from "../models/session.model.js";
import { User, toPublicUserDto } from "../models/user.model.js";
import { AppError } from "../utils/app-error.js";
import { signAccessToken } from "../utils/jwt.js";

const newToken = () => randomBytes(32).toString(AUTH_CONFIG.TOKEN_ENCODING);
const hash = (token: string) =>
  createHash(AUTH_CONFIG.TOKEN_HASH).update(token).digest(AUTH_CONFIG.TOKEN_ENCODING);
const unauthorized = () => new AppError(MESSAGES.AUTH.AUTH_REQUIRED, 401);

export async function startSession(userId: string) {
  const value = newToken();
  const expires = new Date(Date.now() + AUTH_CONFIG.REFRESH_LIFETIME_MS);
  await Session.create({ userId, tokenHash: hash(value), expiresAt: expires });
  return { value, expires };
}

export async function revokeSession(value: string) {
  const digest = hash(value);
  await Session.updateOne(
    { revokedAt: null, $or: [{ tokenHash: digest }, { usedHashes: digest }] },
    { $set: { revokedAt: new Date() } }
  );
}

export async function rotateSession(value?: string) {
  if (!value) throw unauthorized();
  const tokenHash = hash(value);
  const next = newToken();
  const session = await Session.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: hash(next) }, $push: { usedHashes: tokenHash } },
    { returnDocument: RETURN_UPDATED, projection: { userId: 1, expiresAt: 1 } }
  );
  if (!session) {
    await revokeSession(value);
    throw unauthorized();
  }

  const user = await User.findById(session.userId);
  if (!user) {
    await revokeSession(next);
    throw unauthorized();
  }
  return {
    cookie: { value: next, expires: session.expiresAt },
    data: { token: signAccessToken(user.id, user.email), user: toPublicUserDto(user) },
  };
}
