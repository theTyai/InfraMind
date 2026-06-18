import mongoose from "mongoose";
import { config } from "./config.js";

mongoose.set("strictQuery", true);

export async function connectDB(uri = config.MONGODB_URI) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, autoIndex: true });
  // Make sure unique/TTL indexes exist before we accept traffic.
  await Promise.all(Object.values(mongoose.models).map(m => m.syncIndexes().catch(err => console.warn(`[db] index sync ${m.modelName}:`, err.message))));
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

export function dbReady() {
  return mongoose.connection.readyState === 1;
}
