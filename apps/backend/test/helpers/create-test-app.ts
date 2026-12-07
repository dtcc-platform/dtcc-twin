import type { ModuleMetadata } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";

/** Builds the app the way main.ts does. `metadata` adds test-only controllers or providers. */
export async function createTestApp(metadata: ModuleMetadata = {}): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    ...metadata,
    imports: [AppModule, ...(metadata.imports ?? [])],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  // Listening here, on the loopback address only, keeps supertest from binding a port of its own for every request.
  // It binds on all interfaces, and the kernel can give such a bind a port that a stub or another file's app holds
  // on 127.0.0.1; the request, sent to 127.0.0.1, is then answered by that other server.
  await app.listen(0, "127.0.0.1");
  return app;
}
