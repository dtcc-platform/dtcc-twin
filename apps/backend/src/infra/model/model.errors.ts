import { ServiceUnavailableException } from "@nestjs/common";

export class ModelUnavailableError extends ServiceUnavailableException {
  constructor(
    message = "The assistant is unavailable",
    /** Stored on the turn; says which provider failed and how. */
    readonly failure = "agent_unavailable",
  ) {
    super(message);
  }
}
