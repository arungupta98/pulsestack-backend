import { MODEL } from "../constants/database.js";
import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import { VALIDATION_LIMITS } from "../constants/index.js";

export interface IUser {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;

export interface PublicUserDto {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Projects a Mongoose user document into a safe public DTO without sensitive fields.
 */
export function toPublicUserDto(user: IUser): PublicUserDto {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function sanitizeUserSerialization(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.passwordHash;
  delete ret.__v;
  return ret;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: VALIDATION_LIMITS.MIN_NAME_LENGTH,
      maxlength: VALIDATION_LIMITS.MAX_NAME_LENGTH,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: VALIDATION_LIMITS.MAX_EMAIL_LENGTH,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    avatarUrl: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: { transform: sanitizeUserSerialization },
    toObject: { transform: sanitizeUserSerialization },
  }
);

export const User: Model<IUser> = mongoose.models.User ?? mongoose.model<IUser>(MODEL.USER, userSchema);
