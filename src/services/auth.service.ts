import { PROJECTION } from "../constants/database.js";
import bcrypt from "bcrypt";
import {
  AUTH_CONFIG,
  DUMMY_PASSWORD_HASH,
  MESSAGES,
  VALIDATION_LIMITS,
  TEXT_ENCODING,
} from "../constants/index.js";
import { isMongoDuplicateKeyError } from "../utils/mongo-error.js";
import { User, toPublicUserDto, type PublicUserDto } from "../models/user.model.js";
import { AppError } from "../utils/app-error.js";
import { signAccessToken } from "../utils/jwt.js";
import type { LoginInput, RegisterInput } from "../validators/auth.validator.js";

export type RegisteredUserDto = PublicUserDto;

export interface AuthSessionDto {
  token: string;
  user: PublicUserDto;
}

/**
 * Registers a new user account with a bcrypt-hashed password and unique email.
 * Handles both pre-insert duplicate checks and MongoDB E11000 race conditions.
 */
export async function registerUser(input: RegisterInput): Promise<RegisteredUserDto> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();

  const existingUser = await User.exists({ email });
  if (existingUser) {
    throw new AppError(MESSAGES.AUTH.EMAIL_ALREADY_REGISTERED, 409);
  }

  const passwordHash = await bcrypt.hash(input.password, AUTH_CONFIG.BCRYPT_SALT_ROUNDS);

  try {
    const user = await User.create({
      name,
      email,
      passwordHash,
    });

    return toPublicUserDto(user);
  } catch (error) {
    // Handle concurrent registrations racing past the initial User.exists check.
    if (isMongoDuplicateKeyError(error)) {
      throw new AppError(MESSAGES.AUTH.EMAIL_ALREADY_REGISTERED, 409);
    }
    throw error;
  }
}

/**
 * Authenticates a user by email and password and issues a signed HS256 access JWT.
 */
export async function loginUser(input: LoginInput): Promise<AuthSessionDto> {
  const email = input.email.trim().toLowerCase();
  const user = await User.findOne({ email }).select(PROJECTION.PASSWORD);

  if (
    !user ||
    Buffer.byteLength(input.password, TEXT_ENCODING) > VALIDATION_LIMITS.BCRYPT_MAX_PASSWORD_BYTES
  ) {
    await bcrypt.compare(input.password, DUMMY_PASSWORD_HASH);
    throw new AppError(MESSAGES.AUTH.INVALID_CREDENTIALS, 401);
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError(MESSAGES.AUTH.INVALID_CREDENTIALS, 401);
  }

  const token = signAccessToken(user._id.toString(), user.email);

  return {
    token,
    user: toPublicUserDto(user),
  };
}
