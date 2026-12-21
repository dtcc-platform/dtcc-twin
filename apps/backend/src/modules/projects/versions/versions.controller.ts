import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import {
  createVersionBodySchema,
  idParamsSchema,
  offsetPaginationQuerySchema,
  updateVersionBodySchema,
  versionPageSchema,
  versionSchema,
  type CreateVersionBody,
  type IdParams,
  type OffsetPaginationQuery,
  type UpdateVersionBody,
  type Version,
  type VersionPage,
} from "@repo/contracts";
import { CurrentUser, Roles, type AuthUser } from "../../../common/decorators/auth.decorators.js";
import { Serialize } from "../../../common/decorators/serialize.decorator.js";
import { VersionsService } from "./versions.service.js";

// Versions in the logged-in user's own projects, and for an admin in every case study; nobody reaches another user's here.
@Controller()
@Roles("user")
export class VersionsController {
  constructor(private readonly versions: VersionsService) {}

  @Get("projects/:id/versions")
  @Serialize(versionPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: projectId }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<VersionPage> {
    return this.versions.list(user, projectId, query);
  }

  @Post("projects/:id/versions")
  @Serialize(versionSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: projectId }: IdParams,
    @Body({ schema: createVersionBodySchema }) body: CreateVersionBody,
  ): Promise<Version> {
    return this.versions.create(user, projectId, body);
  }

  @Post("versions/:id/duplicate")
  @Serialize(versionSchema)
  duplicate(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<Version> {
    return this.versions.duplicate(user, id);
  }

  @Patch("versions/:id")
  @Serialize(versionSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: updateVersionBodySchema }) body: UpdateVersionBody,
  ): Promise<Version> {
    return this.versions.update(user, id, body);
  }

  @Delete("versions/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<void> {
    return this.versions.remove(user, id);
  }
}
