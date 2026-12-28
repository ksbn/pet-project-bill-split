import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // The app refuses to load without a secret
    env: { JWT_SECRET: "test-only-secret" },
  },
});
