import { model, Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const OWNER_LIMIT = 3;

const monitorFields = new Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
  method: { type: String, enum: ["GET", "HEAD"], required: true },
  intervalSec: { type: Number, enum: [60, 300, 600], required: true },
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

const workspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  ownerSlot: { type: Number, required: true, min: 1, max: OWNER_LIMIT },
  monitors: { type: [monitorFields], select: false, default: [] },
  members: [{
    _id: false,
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["owner", "admin", "viewer"], required: true },
  }],
}, { timestamps: true });

workspaceSchema.index({ ownerId: 1, ownerSlot: 1 }, { unique: true });
workspaceSchema.index({ "members.userId": 1, createdAt: -1, _id: -1 });

export type WorkspaceDocument = HydratedDocument<InferSchemaType<typeof workspaceSchema>>;
export const Workspace = model("Workspace", workspaceSchema);
