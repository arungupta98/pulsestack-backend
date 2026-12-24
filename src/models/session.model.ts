import { MODEL } from "../constants/database.js";
import { model, Schema } from "mongoose";

// One document per login keeps rotation and replay revocation atomic.
const sessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: MODEL.USER, required: true },
  tokenHash: { type: String, required: true, unique: true },
  usedHashes: { type: [String], default: [] },
  expiresAt: { type: Date, required: true, expires: 0 },
  revokedAt: { type: Date, default: null },
});

export const Session = model(MODEL.SESSION, sessionSchema);
