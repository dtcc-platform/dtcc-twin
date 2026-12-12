import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // No "module" condition: it picks a package's bundler build, and the AWS SDK's imports without file extensions,
  // which Node refuses. Without it packages resolve as they do when the app runs.
  ssr: { resolve: { conditions: ["@repo/source", "node", "development|production"] } },
  test: {
    projects: [
      { test: { name: "unit", include: ["src/**/*.spec.ts"] } },
      {
        test: {
          name: "e2e",
          include: ["test/**/*.e2e-spec.ts"],
          globalSetup: ["test/global-setup.ts"],
          setupFiles: ["test/setup-env.ts"],
        },
      },
    ],
  },
});
