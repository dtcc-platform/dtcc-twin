import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { idParamsSchema } from "@repo/contracts";
import type { AuthenticatedRequest } from "../../common/decorators/auth.decorators.js";
import { ChatsService } from "./chats.service.js";

/**
 * Answers NOT_FOUND for a turn that is not the caller's. An `@Sse()` handler can't: Nest opens the stream before an
 * async handler is done, and an error after that is an event, not an error response.
 */
@Injectable()
export class TurnOwnerGuard implements CanActivate {
  constructor(private readonly chats: ChatsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const turn = idParamsSchema.safeParse(params);
    // Not an id: the validation pipe answers it.
    if (!user || !turn.success) return true;
    await this.chats.getTurnState(user.userId, turn.data.id);
    return true;
  }
}
