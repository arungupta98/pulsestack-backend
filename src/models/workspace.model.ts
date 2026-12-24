import { VALIDATION_LIMITS } from "../constants/index.js";
import { MODEL, DB_PATH } from "../constants/database.js";
import { MONITOR_METHODS, MONITOR_INTERVALS } from "../constants/monitor.js";
import { ROLE, OWNER_LIMIT } from "../constants/workspace.js";
import { model, Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

const monitorFields = new Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
  method: { type: String, enum: MONITOR_METHODS, required: true },
  intervalSec: { type: Number, enum: MONITOR_INTERVALS, required: true },
  timeoutMs: { type: Number, required: true },
  expectedStatusMin: { type: Number, required: true },
  expectedStatusMax: { type: Number, required: true },
  failureThreshold: { type: Number, required: true },
  recoveryThreshold: { type: Number, required: true },
  enabled: { type: Boolean, required: true },
  configVersion: { type: Number, required: true },
  currentState: { type: String, required: true },
  createdAt: { type: Date, required: true },
  lastCheckAt: { type: Date, default: null },
});

const workspaceSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: VALIDATION_LIMITS.MIN_NAME_LENGTH,
      maxlength: VALIDATION_LIMITS.MAX_NAME_LENGTH,
    },
    ownerId: { type: Schema.Types.ObjectId, ref: MODEL.USER, required: true },
    ownerSlot: { type: Number, required: true, min: 1, max: OWNER_LIMIT },
    monitors: { type: [monitorFields], select: false, default: [] },
    members: [
      {
        _id: false,
        userId: { type: Schema.Types.ObjectId, ref: MODEL.USER, required: true },
        role: { type: String, enum: Object.values(ROLE), required: true },
      },
    ],
  },
  { timestamps: true }
);

workspaceSchema.index({ ownerId: 1, ownerSlot: 1 }, { unique: true });
workspaceSchema.index({ [DB_PATH.MEMBER_ID]: 1, createdAt: -1, _id: -1 });

export type WorkspaceDocument = HydratedDocument<InferSchemaType<typeof workspaceSchema>>;
export const Workspace = model(MODEL.WORKSPACE, workspaceSchema);
