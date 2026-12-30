import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "./logger.js";

// Unknown filter fields are dropped instead of being sent to MongoDB.
// Operator injection ($gt, $where…) is blocked earlier by Joi and the sanitize middleware.
mongoose.set("strictQuery", true);

export async function connectDatabase(uri = env.mongoUri): Promise<typeof mongoose> {
  mongoose.connection.on("connected", () => logger.info("MongoDB connected"));
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("error", (err) => logger.error({ err }, "MongoDB error"));

  return mongoose.connect(uri, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
    // Build indexes automatically outside production; in production run `npm run seed` / syncIndexes once.
    autoIndex: !env.isProd,
  });
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.connection.close();
}

export const isDatabaseReady = () => mongoose.connection.readyState === 1;
