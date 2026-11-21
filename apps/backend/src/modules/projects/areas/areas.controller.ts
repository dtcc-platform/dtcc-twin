import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import {
  areaPageSchema,
  areaSchema,
  createAreaBodySchema,
  idParamsSchema,
  offsetPaginationQuerySchema,
  type Area,
  type AreaPage,
  type CreateAreaBody,
  type IdParams,
  type OffsetPaginationQuery,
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
}
