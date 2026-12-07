import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { EnvConfigService } from "../../config/env.schema.js";

/**
 * BullMQ over Valkey, for work that runs outside a request. A module registers its own queue with
 * `BullModule.registerQueue({ name })` and processes it in a `<name>.processor.ts`.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: EnvConfigService) => ({
        // BullMQ opens its own connections: a worker's must wait for Valkey to come back, while the
        // app's client in ValkeyModule fails a command at once.
        connection: connectionOf(config.get("VALKEY_URL", { infer: true })),
        prefix: config.get("QUEUE_PREFIX", { infer: true }),
      }),
    }),
  ],
})
export class QueueModule {}

function connectionOf(valkeyUrl: string) {
  const url = new URL(valkeyUrl);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.pathname.length > 1 ? { db: Number(url.pathname.slice(1)) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}
