import type { ModuleMetadata } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test, type TestingModuleBuilder } from "@nestjs/testing";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";

/**
 * Builds the app the way main.ts does. `metadata` adds test-only controllers or providers; `override` replaces
 * a provider, such as the model client: `(builder) => builder.overrideProvider(MODEL_CLIENT).useValue(model)`.
 */
export async function createTestApp(
  metadata: ModuleMetadata = {},
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<NestExpressApplication> {
  const moduleRef = await override(
    Test.createTestingModule({
      ...metadata,
      imports: [AppModule, ...(metadata.imports ?? [])],
    }),
  ).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  // On loopback, once: Supertest otherwise binds every address for each request, and on macOS a stub server on
  // 127.0.0.1 in another test file can then hold the same port and answer the request.
  await app.listen(0, "127.0.0.1");
  return app;
}
