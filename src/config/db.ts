import mongoose from "mongoose";
import { MESSAGES } from "../constants/index.js";

/**
 * Connects to MongoDB using the provided URI or `process.env.MONGODB_URI`.
 * Throws immediately if no connection string is configured.
 */
export async function connectDatabase(uri?: string): Promise<typeof mongoose> {
  const mongoUri = uri ?? process.env.MONGODB_URI;

  if (!mongoUri || mongoUri.trim() === "") {
    throw new Error(MESSAGES.SYSTEM.MONGODB_URI_REQUIRED);
  }

  return mongoose.connect(mongoUri);
}

/**
 * Closes the active Mongoose connection if one is open.
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
