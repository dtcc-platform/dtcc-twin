import { Logger } from "@nestjs/common";
import { ModelClient, type ModelReply } from "./model.client.js";
import { ModelUnavailableError } from "./model.errors.js";

/** Stands in while no provider is configured, so the app boots without one and chat questions answer 503. */
export class UnconfiguredModel extends ModelClient {
  readonly provider = "none";
  readonly model = "none";
  override readonly configured = false;

  constructor(missing: string) {
    super();
    new Logger(UnconfiguredModel.name).warn(
      `The model is not configured: ${missing} is empty, so chat questions answer 503`,
    );
  }

  reply(): Promise<ModelReply> {
    return Promise.reject(new ModelUnavailableError());
  }
}
