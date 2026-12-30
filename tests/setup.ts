import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, afterEach, beforeAll } from "vitest";
import { connectDatabase } from "../src/config/db.js";

/*
 * Each test file gets a throw-away MongoDB. To use an installed mongod instead of
 * downloading one, set MONGOMS_SYSTEM_BINARY (e.g. "C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe").
 */
let mongo: MongoMemoryReplSet;

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(mongo.getUri("sunvika_test"));
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});

afterEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
