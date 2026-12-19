import { model, Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const OWNER_LIMIT = 3;

const workspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  ownerSlot: { type: Number, required: true, min: 1, max: OWNER_LIMIT },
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
