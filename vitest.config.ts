import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
      // Placeholder: tests/setup.ts connects to an in-memory MongoDB instead.
      MONGODB_URI: "mongodb://127.0.0.1:27017/unused",
      JWT_ACCESS_SECRET: "test-access-secret-0123456789-0123456789-abcdef",
      JWT_REFRESH_SECRET: "test-refresh-secret-0123456789-0123456789-abcdef",
      IP_HASH_SALT: "test-salt-123",
      // Tests store files on local disk, never in the real S3 bucket.
      STORAGE_DRIVER: "local",
      UPLOAD_DIR: "node_modules/.cache/test-uploads",
      PUBLIC_URL: "http://api.test",
      CORS_ORIGINS: "http://localhost:3000",
      // Tests never send real e-mail.
      SMTP_HOST: "",
    },
  },
});
