import { Logger, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { EnvConfigService } from "../../config/env.schema.js";
import { BedrockModelClient, type ThinkingLevel } from "./bedrock.adapter.js";
import { MODEL_CLIENT, type ModelClient } from "./model.client.js";

const logger = new Logger("Model");
const thinkingLevels: string[] = ["low", "medium", "high"] satisfies ThinkingLevel[];

// A missing or wrong setting never stops the backend: there is no client, and the chat reports itself unavailable.
function createModelClient(config: EnvConfigService): ModelClient | undefined {
  const provider = config.get("MODEL_PROVIDER", { infer: true });
  const modelId = config.get("MODEL_ID", { infer: true });
  const thinking = config.get("MODEL_THINKING_LEVEL", { infer: true });
  const region = config.get("AWS_REGION", { infer: true });
  const apiKey = config.get("AWS_BEARER_TOKEN_BEDROCK", { infer: true });

  const problem =
    provider === undefined
      ? "MODEL_PROVIDER is empty"
      : provider !== "bedrock"
        ? `MODEL_PROVIDER "${provider}" is not a provider; use bedrock`
        : modelId === undefined
          ? "MODEL_ID is empty"
          : !thinkingLevels.includes(thinking)
            ? `MODEL_THINKING_LEVEL "${thinking}" is not low, medium or high`
            : region === undefined || apiKey === undefined
              ? "AWS_REGION or AWS_BEARER_TOKEN_BEDROCK is empty"
              : undefined;
  if (problem !== undefined || modelId === undefined || region === undefined || apiKey === undefined) {
    logger.warn(`The agent is unavailable: ${problem ?? "the model is not configured"}`);
    return undefined;
  }
  return new BedrockModelClient({ region, apiKey, modelId, thinking: thinking as ThinkingLevel });
}

@Module({
  providers: [{ provide: MODEL_CLIENT, inject: [ConfigService], useFactory: createModelClient }],
  exports: [MODEL_CLIENT],
})
export class ModelModule {}
