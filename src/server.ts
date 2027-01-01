import { createServer } from "node:http";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { checkMail } from "./services/mail.service.js";
import { checkStorage } from "./services/storage.service.js";

async function bootstrap() {
  await connectDatabase();
  await checkStorage();
  // Not awaited: a slow mail server must not delay start-up.
  void checkMail();

  const app = createApp();
  const server = createServer(app);

  // Slow-client (slowloris) protection; keep-alive longer than typical load balancer idle timeouts.
  server.requestTimeout = 30_000;
  server.headersTimeout = 20_000;
  server.keepAliveTimeout = 65_000;

  server.listen(env.port, () => {
    logger.info(`Sunvika API listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down gracefully…");

    const force = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
    force.unref();

    server.close(async () => {
      await disconnectDatabase().catch((err) => logger.error({ err }, "Error closing MongoDB"));
      logger.info("Shutdown complete");
      process.exit(code);
    });
    server.closeIdleConnections();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection");
    shutdown("unhandledRejection", 1);
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "Uncaught exception");
    shutdown("uncaughtException", 1);
  });
}

bootstrap().catch((err) => {
  logger.fatal({ err }, "Failed to start server");
  process.exit(1);
});
