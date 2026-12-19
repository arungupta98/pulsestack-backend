import { z } from "zod";
import { MESSAGES, VALIDATION_LIMITS } from "../constants/index.js";

export const emailSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined
        ? MESSAGES.VALIDATION.EMAIL_REQUIRED
        : MESSAGES.VALIDATION.EMAIL_STRING,
  })
  .trim()
  .min(1, MESSAGES.VALIDATION.EMAIL_REQUIRED)
  .pipe(
    z
      .string()
      .max(VALIDATION_LIMITS.MAX_EMAIL_LENGTH, MESSAGES.VALIDATION.EMAIL_MAX)
      .pipe(z.email(MESSAGES.VALIDATION.EMAIL_INVALID))
  )
  .transform((value) => value.toLowerCase());

/**
 * Zod validation schema for `POST /api/v1/auth/register`.
 * Rejects unexpected fields, validates UTF-8 byte length for bcrypt, and normalizes name/email.
 */
export const registerSchema = z
  .object({
    name: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? MESSAGES.VALIDATION.NAME_REQUIRED
            : MESSAGES.VALIDATION.NAME_STRING,
      })
      .trim()
      .min(1, MESSAGES.VALIDATION.NAME_REQUIRED)
      .pipe(
        z
          .string()
          .min(VALIDATION_LIMITS.MIN_NAME_LENGTH, MESSAGES.VALIDATION.NAME_MIN)
          .max(VALIDATION_LIMITS.MAX_NAME_LENGTH, MESSAGES.VALIDATION.NAME_MAX)
      ),
    email: emailSchema,
    password: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? MESSAGES.VALIDATION.PASSWORD_REQUIRED
            : MESSAGES.VALIDATION.PASSWORD_STRING,
      })
      .min(1, MESSAGES.VALIDATION.PASSWORD_REQUIRED)
      .pipe(
        z
          .string()
          .min(
            VALIDATION_LIMITS.MIN_PASSWORD_LENGTH,
            MESSAGES.VALIDATION.PASSWORD_MIN
          )
          .refine(
            (value) =>
              Buffer.byteLength(value, "utf8") <=
              VALIDATION_LIMITS.BCRYPT_MAX_PASSWORD_BYTES,
            MESSAGES.VALIDATION.PASSWORD_MAX_BYTES
          )
      ),
  })
  .strict();

/**
 * Zod validation schema for `POST /api/v1/auth/login`.
 */
export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? MESSAGES.VALIDATION.PASSWORD_REQUIRED
            : MESSAGES.VALIDATION.PASSWORD_STRING,
      })
      .min(1, MESSAGES.VALIDATION.PASSWORD_REQUIRED),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
