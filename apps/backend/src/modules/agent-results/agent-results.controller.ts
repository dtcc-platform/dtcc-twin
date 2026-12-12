import { Controller, Get, HttpStatus, Logger, Param, Query, Res, StreamableFile } from "@nestjs/common";
import {
  agentResultPageSchema,
  idParamsSchema,
  offsetPaginationQuerySchema,
  type AgentResultPage,
  type IdParams,
  type OffsetPaginationQuery,
} from "@repo/contracts";
import type { Response } from "express";
import { CurrentUser, Roles, type AuthUser } from "../../common/decorators/auth.decorators.js";
import { FileResponse } from "../../common/decorators/file-response.decorator.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { AgentResultsService } from "./agent-results.service.js";

// The files the agent made for the logged-in user; nobody, admins included, reaches another user's here.
@Controller("agent-results")
@Roles("user")
export class AgentResultsController {
  private readonly logger = new Logger(AgentResultsController.name);

  constructor(private readonly agentResults: AgentResultsService) {}

  @Get()
  @Serialize(agentResultPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<AgentResultPage> {
    return this.agentResults.list(user.userId, query);
  }

  @Get(":id/file")
  @FileResponse("application/geo+json", "text/csv", "application/pdf", "image/png")
  async file(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const { content, fileName, mediaType } = await this.agentResults.file(user.userId, id);
    // As a job's file is sent: Nest stops without closing the file when the client goes away.
    response.once("close", () => content.destroy());
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`;
    const file = new StreamableFile(content, { type: mediaType, disposition });
    // In place of Nest's default, which answers 400 with the error's message.
    return file.setErrorHandler((error) => {
      this.logger.error(`Sending agent result ${id} failed: ${error.message}`);
      if (response.headersSent) response.destroy(error);
      else response.status(HttpStatus.INTERNAL_SERVER_ERROR).end();
    });
  }
}
