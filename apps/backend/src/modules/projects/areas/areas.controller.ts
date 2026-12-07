import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import {
  areaPageSchema,
  areaSchema,
  createAreaBodySchema,
  idParamsSchema,
  offsetPaginationQuerySchema,
  updateAreaBodySchema,
  type Area,
  type AreaPage,
  type CreateAreaBody,
  type IdParams,
  type OffsetPaginationQuery,
  type UpdateAreaBody,
} from "@repo/contracts";
import { CurrentUser, Roles, type AuthUser } from "../../../common/decorators/auth.decorators.js";
import { Serialize } from "../../../common/decorators/serialize.decorator.js";
import { AreasService } from "./areas.service.js";

// Areas in the logged-in user's own projects; nobody, admins included, reaches another user's here.
@Controller()
@Roles("user")
export class AreasController {
  constructor(private readonly areas: AreasService) {}

  @Get("versions/:id/areas")
  @Serialize(areaPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: versionId }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<AreaPage> {
    return this.areas.list(user.userId, versionId, query);
  }

  @Post("versions/:id/areas")
  @Serialize(areaSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: versionId }: IdParams,
    @Body({ schema: createAreaBodySchema }) body: CreateAreaBody,
  ): Promise<Area> {
    return this.areas.create(user.userId, versionId, body);
  }

  @Patch("areas/:id")
  @Serialize(areaSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: updateAreaBodySchema }) body: UpdateAreaBody,
  ): Promise<Area> {
    return this.areas.update(user.userId, id, body);
  }

  @Delete("areas/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<void> {
    return this.areas.remove(user.userId, id);
  }
}
