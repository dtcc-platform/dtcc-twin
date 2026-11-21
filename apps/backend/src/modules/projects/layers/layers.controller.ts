import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import {
  createLayerBodySchema,
  idParamsSchema,
  layerPageSchema,
  layerSchema,
  offsetPaginationQuerySchema,
  type CreateLayerBody,
  type IdParams,
  type Layer,
  type LayerPage,
  type OffsetPaginationQuery,
} from "@repo/contracts";
import { CurrentUser, Roles, type AuthUser } from "../../../common/decorators/auth.decorators.js";
import { Serialize } from "../../../common/decorators/serialize.decorator.js";
import { LayersService } from "./layers.service.js";

// Layers in the logged-in user's own projects; nobody, admins included, reaches another user's here.
@Controller()
@Roles("user")
export class LayersController {
  constructor(private readonly layers: LayersService) {}

  @Get("areas/:id/layers")
  @Serialize(layerPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: areaId }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<LayerPage> {
    return this.layers.list(user.userId, areaId, query);
  }

  @Post("areas/:id/layers")
  @Serialize(layerSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id: areaId }: IdParams,
    @Body({ schema: createLayerBodySchema }) body: CreateLayerBody,
  ): Promise<Layer> {
    return this.layers.create(user.userId, areaId, body);
  }
}
