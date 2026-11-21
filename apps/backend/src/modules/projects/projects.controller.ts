import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import {
  createProjectBodySchema,
  idParamsSchema,
  offsetPaginationQuerySchema,
  projectPageSchema,
  projectSchema,
  updateProjectBodySchema,
  type CreateProjectBody,
  type IdParams,
  type OffsetPaginationQuery,
  type Project,
  type ProjectPage,
  type UpdateProjectBody,
} from "@repo/contracts";
import { CurrentUser, Roles, type AuthUser } from "../../common/decorators/auth.decorators.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { ProjectsService } from "./projects.service.js";

// The logged-in user's own projects; nobody, admins included, reaches another user's here.
@Controller("projects")
@Roles("user")
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @Serialize(projectPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<ProjectPage> {
    return this.projects.list(user.userId, query);
  }

  @Get(":id")
  @Serialize(projectSchema)
  get(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<Project> {
    return this.projects.get(user.userId, id);
  }

  @Post()
  @Serialize(projectSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createProjectBodySchema }) body: CreateProjectBody,
  ): Promise<Project> {
    return this.projects.create(user.userId, body);
  }

  @Patch(":id")
  @Serialize(projectSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: updateProjectBodySchema }) body: UpdateProjectBody,
  ): Promise<Project> {
    return this.projects.update(user.userId, id, body);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<void> {
    return this.projects.remove(user.userId, id);
  }
}
