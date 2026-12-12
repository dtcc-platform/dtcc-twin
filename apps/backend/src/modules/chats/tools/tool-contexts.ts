import { BadRequestException, Injectable } from "@nestjs/common";
import type { Area } from "@repo/contracts";
import { AreasService } from "../../projects/areas/areas.service.js";
import type { ToolContext } from "./tool.js";

/** What the loop knows of a turn before any area is looked up. */
type Fixed = Omit<ToolContext, "area" | "areas">;

// As many as the workspace itself loads for a version.
export const maxAreasPerVersion = 100;

/** Makes the context a turn's tools run in. The one place that decides which areas a tool can reach. */
@Injectable()
export class ToolContexts {
  constructor(private readonly areas: AreasService) {}

  create(where: Fixed): ToolContext {
    return {
      ...where,
      area: (name) => (name === undefined ? this.openArea(where) : this.namedArea(where, name)),
      areas: () => this.areasOf(where),
    };
  }

  /** The open version's areas, in the order the workspace lists them; none when no version is open. */
  async areasOf({ userId, versionId }: Pick<ToolContext, "userId" | "versionId">): Promise<Area[]> {
    if (versionId === null) return [];
    return (await this.areas.list(userId, versionId, { limit: maxAreasPerVersion, offset: 0 })).items;
  }

  private async openArea({ userId, areaId }: Fixed): Promise<Area> {
    if (areaId === null) throw new BadRequestException("No area is open");
    return this.areas.get(userId, areaId);
  }

  private async namedArea(where: Fixed, name: string): Promise<Area> {
    if (where.versionId === null) throw new BadRequestException("No version is open, so there are no areas");
    const areas = await this.areasOf(where);
    const wanted = name.trim().toLowerCase();
    const named = areas.filter((candidate) => candidate.name.toLowerCase() === wanted);
    // A name is not unique in a version; the first of several is not the one meant.
    if (named.length > 1) {
      throw new BadRequestException(
        `The open version has ${String(named.length)} areas named "${name}". ` +
          "Ask the user to rename one, or to open the one they mean",
      );
    }
    if (named[0]) return named[0];
    const names = areas.map((candidate) => `"${candidate.name}"`).join(", ") || "none";
    throw new BadRequestException(`The open version has no area named "${name}". Its areas: ${names}`);
  }
}
