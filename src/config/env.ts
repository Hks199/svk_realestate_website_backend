import Joi from "joi";

/**
 * Environment is validated once at boot. The process refuses to start with a
 * missing or weak secret instead of failing later at runtime.
 */
const csv = (v: string) =>
  v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const schema = Joi.object({
  NODE_ENV: Joi.string().valid("development", "production", "test").default("development"),
  PORT: Joi.number().port().default(5000),
  TRUST_PROXY: Joi.number().integer().min(0).default(0),
  LOG_LEVEL: Joi.string().valid("fatal", "error", "warn", "info", "debug", "trace", "silent").default("info"),

  MONGODB_URI: Joi.string()
    .uri({ scheme: ["mongodb", "mongodb+srv"] })
    .required(),

  CORS_ORIGINS: Joi.string().default("http://localhost:3000"),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).invalid(Joi.ref("JWT_ACCESS_SECRET")).required().messages({
    "any.invalid": "JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET",
  }),
  JWT_ACCESS_TTL: Joi.string().default("15m"),
  JWT_REFRESH_TTL: Joi.string().default("7d"),
  COOKIE_SECURE: Joi.boolean().default(false),
  COOKIE_DOMAIN: Joi.string().allow("").default(""),

  IP_HASH_SALT: Joi.string().min(8).required(),

  ADMIN_NAME: Joi.string().default("Sunvika Admin"),
  ADMIN_EMAIL: Joi.string().email().allow(""),
  ADMIN_PASSWORD: Joi.string().allow(""),

  SMTP_HOST: Joi.string().allow("").default(""),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow("").default(""),
  SMTP_PASS: Joi.string().allow("").default(""),
  /** Same as SMTP_PASS (either name works). For Gmail / Google Workspace use an App Password. */
  SMTP_PASSWORD: Joi.string().allow("").default(""),
  MAIL_FROM: Joi.string().default("Sunvika Website <no-reply@sunvika.in>"),
  /** Same as MAIL_FROM; wins when both are set. Gmail only sends as SMTP_USER (or its verified aliases). */
  SMTP_FROM: Joi.string().allow("").default(""),
  /** Who gets new-lead alerts (comma-separated). Defaults to SMTP_USER's mailbox. */
  LEAD_NOTIFY_TO: Joi.string().allow("").default(""),

  /** Public base URL of this API, used to build absolute links to uploaded files. */
  PUBLIC_URL: Joi.string().uri({ scheme: ["http", "https"] }).default("http://localhost:5000"),
  UPLOAD_DIR: Joi.string().default("uploads"),

  /** Where uploaded files live: "s3" (the default when a media bucket is set) or "local" disk (tests only). */
  STORAGE_DRIVER: Joi.string().valid("s3", "local"),
  AWS_REGION: Joi.string().allow("").default(""),
  AWS_ACCESS_KEY_ID: Joi.string().allow("").default(""),
  AWS_SECRET_ACCESS_KEY: Joi.string().allow("").default(""),
  PROCESS_S3_BUCKET: Joi.string().allow("").default(""),
  CUSTOMER_DOCUMENT_S3_BUCKET: Joi.string().allow("").default(""),
  /** Bucket for website media. Defaults to CUSTOMER_DOCUMENT_S3_BUCKET. */
  MEDIA_S3_BUCKET: Joi.string().allow("").default(""),
  /** Folder inside the bucket, so this site's files never mix with other apps' files. */
  S3_PREFIX: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9-]{0,40}$/)
    .default("realestate-website"),

  /**
   * The website's on-demand revalidation endpoint(s), called after content changes. Optional.
   * Comma-separated to refresh several copies at once, e.g. the live site and a local one.
   */
  WEBSITE_REVALIDATE_URL: Joi.string()
    .trim()
    .pattern(/^https?:\/\/[^\s,]+(\s*,\s*https?:\/\/[^\s,]+)*$/)
    .allow("")
    .default("")
    .messages({ "string.pattern.base": "WEBSITE_REVALIDATE_URL must be one or more http(s) URLs separated by commas" }),
  REVALIDATE_SECRET: Joi.string()
    .allow("")
    .default("")
    .when("WEBSITE_REVALIDATE_URL", { is: Joi.string().min(1), then: Joi.string().min(24).required() }),
}).unknown(true);

const { value, error } = schema.validate(process.env, { abortEarly: false, convert: true });

if (error) {
  // Logger is not available yet: this is the one place stderr is used directly.
  process.stderr.write(
    `\n✖ Invalid environment configuration:\n${error.details.map((d) => `  • ${d.message}`).join("\n")}\n` +
      "  Copy .env.example to .env and fill in the values.\n\n",
  );
  process.exit(1);
}

const mediaBucket = ((value?.MEDIA_S3_BUCKET as string) || (value?.CUSTOMER_DOCUMENT_S3_BUCKET as string) || "").trim();
const storageDriver = ((value?.STORAGE_DRIVER as string) || (mediaBucket ? "s3" : "local")) as "s3" | "local";
if (storageDriver === "s3") {
  const missing = [
    !mediaBucket && "MEDIA_S3_BUCKET (or CUSTOMER_DOCUMENT_S3_BUCKET)",
    !value.AWS_REGION && "AWS_REGION",
  ].filter(Boolean);
  if (missing.length) {
    process.stderr.write(`\n✖ Invalid environment configuration:\n  • S3 storage needs ${missing.join(" and ")}\n\n`);
    process.exit(1);
  }
}

const v = value as Record<string, string | number | boolean>;

export const env = {
  nodeEnv: v.NODE_ENV as "development" | "production" | "test",
  isProd: v.NODE_ENV === "production",
  isTest: v.NODE_ENV === "test",
  port: v.PORT as number,
  trustProxy: v.TRUST_PROXY as number,
  logLevel: v.LOG_LEVEL as string,
  mongoUri: v.MONGODB_URI as string,
  corsOrigins: csv(v.CORS_ORIGINS as string),
  jwt: {
    accessSecret: v.JWT_ACCESS_SECRET as string,
    refreshSecret: v.JWT_REFRESH_SECRET as string,
    accessTtl: v.JWT_ACCESS_TTL as string,
    refreshTtl: v.JWT_REFRESH_TTL as string,
  },
  cookie: {
    secure: v.COOKIE_SECURE as boolean,
    domain: (v.COOKIE_DOMAIN as string) || undefined,
  },
  ipHashSalt: v.IP_HASH_SALT as string,
  admin: {
    name: v.ADMIN_NAME as string,
    email: (v.ADMIN_EMAIL as string) || "",
    password: (v.ADMIN_PASSWORD as string) || "",
  },
  mail: {
    host: v.SMTP_HOST as string,
    port: v.SMTP_PORT as number,
    secure: v.SMTP_SECURE as boolean,
    user: v.SMTP_USER as string,
    pass: (v.SMTP_PASS as string) || (v.SMTP_PASSWORD as string),
    from: (v.SMTP_FROM as string) || (v.MAIL_FROM as string),
    notifyTo: csv((v.LEAD_NOTIFY_TO as string) || (v.SMTP_USER as string) || ""),
  },
  publicUrl: (v.PUBLIC_URL as string).replace(/\/+$/, ""),
  uploadDir: v.UPLOAD_DIR as string,
  storage: {
    driver: storageDriver,
    region: v.AWS_REGION as string,
    mediaBucket,
    processBucket: v.PROCESS_S3_BUCKET as string,
    prefix: v.S3_PREFIX as string,
  },
  revalidate: {
    urls: csv(v.WEBSITE_REVALIDATE_URL as string),
    secret: v.REVALIDATE_SECRET as string,
  },
} as const;
