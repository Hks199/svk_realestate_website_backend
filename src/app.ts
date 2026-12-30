import { randomUUID } from "node:crypto";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors, { type CorsOptions } from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { isDatabaseReady } from "./config/db.js";
import { logger } from "./config/logger.js";
import { errorHandler, notFound } from "./middlewares/error.middleware.js";
import { apiLimiter } from "./middlewares/rateLimit.middleware.js";
import { sanitizeInput } from "./middlewares/sanitize.middleware.js";
import apiRoutes from "./routes/index.js";
import { uploadsHandler } from "./services/storage.service.js";

const REQUEST_ID = /^[\w-]{8,64}$/;

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  // Needed for correct client IPs (rate limits, IP hashing) behind Nginx / a load balancer.
  app.set("trust proxy", env.trustProxy);
  app.set("query parser", "simple"); // no nested objects from the query string: ?a[b]=c stays a flat key

  /* ───────── Observability ───────── */
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
      autoLogging: { ignore: (req) => req.url === "/health" },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  /* ───────── Security headers ───────── */
  app.use(
    helmet({
      // JSON API: nothing may be rendered, framed or scripted from its responses.
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
      hsts: env.isProd ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false,
    }),
  );

  /* ───────── CORS: explicit allow-list only ───────── */
  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      // No Origin header = server-to-server / curl / same-origin: allowed (auth still applies).
      if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true, // refresh-token cookie
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy", "Retry-After", "Content-Disposition"],
    maxAge: 600,
  };
  app.use(cors(corsOptions));

  /* ───────── Uploaded files ─────────
     Streamed from S3 (or local disk in tests) as inert downloads that the website may embed.
     Names are random UUIDs, so they are cached for a year. */
  app.use("/uploads", uploadsHandler());

  /* ───────── Parsing (small limits: files only go through /media, as multipart) ───────── */
  app.use(compression());
  app.use(express.json({ limit: "100kb", strict: true }));
  app.use(express.urlencoded({ extended: false, limit: "50kb", parameterLimit: 100 }));
  app.use(cookieParser());

  /* ───────── Input hygiene: NoSQL-injection, XSS, parameter pollution ───────── */
  app.use(sanitizeInput);

  /* ───────── Health checks (for Docker / PM2 / load balancer) ───────── */
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: Math.round(process.uptime()) });
  });
  app.get("/ready", (_req, res) => {
    const ready = isDatabaseReady();
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable", database: ready });
  });

  /* ───────── API ───────── */
  app.use("/api", apiLimiter, (_req, res, next) => {
    res.set("Cache-Control", "no-store"); // controllers opt in to caching for public data
    next();
  });
  app.use("/api/v1", apiRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
