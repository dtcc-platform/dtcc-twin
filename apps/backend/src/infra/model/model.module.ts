import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { EnvConfigService } from "../../config/env.schema.js";
import { ModelClient } from "./model.client.js";
import { UnconfiguredModel } from "./unconfigured-model.js";

@Module({
  providers: [
    {
      provide: ModelClient,
      inject: [ConfigService],
      useFactory: async (config: EnvConfigService) => {
        switch (config.get("MODEL_PROVIDER", { infer: true })) {
          // Imported lazily: loading the Bedrock SDK eagerly fails under Vitest (Smithy's extensionless ESM imports).
          case "bedrock": {
            if (!config.get("AWS_BEARER_TOKEN_BEDROCK", { infer: true }))
              return new UnconfiguredModel("AWS_BEARER_TOKEN_BEDROCK");
            const { BedrockModel } = await import("./bedrock-model.js");
            return new BedrockModel(config);
          }
          case "anthropic": {
            if (!config.get("ANTHROPIC_API_KEY", { infer: true })) return new UnconfiguredModel("ANTHROPIC_API_KEY");
            const { AnthropicModel } = await import("./anthropic-model.js");
            return new AnthropicModel(config);
          }
          // Unset, or the empty string .env.example ships.
          default:
            return new UnconfiguredModel("MODEL_PROVIDER");
        }
      },
    },
  ],
  exports: [ModelClient],
})
export class ModelModule {}
