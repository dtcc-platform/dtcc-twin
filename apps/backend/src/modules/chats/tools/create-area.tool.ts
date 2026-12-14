import { BadRequestException, Injectable } from "@nestjs/common";
import { areaBoxSchema, type AreaBox } from "@repo/contracts";
import { z } from "zod";
import { areaSize, areaSquareKilometres } from "../../../common/geo/metres.js";
import { AreasService } from "../../projects/areas/areas.service.js";
import { SavedAreasService } from "../../saved-areas/saved-areas.service.js";
import { maxAreaSquareKilometres } from "../chats.constants.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

// How many of the user's saved areas are named when the one asked for is not among them.
const namesToldOf = 20;

const input = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "A name for the area, such as the place's. Left out, a saved area gives its own and a box gets a number.",
      ),
    savedArea: z.string().optional().describe("The name of the user's saved area to create it from."),
    box: areaBoxSchema
      .optional()
      .describe("The box in WGS84 degrees: coordinates the user typed, or the box find_place gave for the place."),
  })
  .refine((value) => (value.savedArea === undefined) !== (value.box === undefined), {
    message: "Give either savedArea or box, not both and not neither",
  });
type Input = z.infer<typeof input>;

@Injectable()
export class CreateAreaTool implements Tool<Input> {
  readonly name = "create_area";
  readonly description =
    "Creates an area in the open version from one of the user's saved areas, from coordinates, or from a place " +
    "find_place returned. Use it when the user asks for an area. For a place name, only after the user has " +
    `agreed to the place and its size. An area above ${String(maxAreaSquareKilometres)} km² is refused.`;
  readonly input = input;

  constructor(
    private readonly areas: AreasService,
    private readonly savedAreas: SavedAreasService,
  ) {}

  label(): ToolLabel {
    return { text: "Creating an area" };
  }

  async execute({ name, savedArea, box }: Input, context: ToolContext): Promise<ToolResult> {
    if (context.versionId === null) {
      throw new BadRequestException("No project is open, so there is nowhere to create an area");
    }
    const from = box ? { name, box } : await this.fromSaved(context.userId, savedArea ?? "", name);
    const size = areaSquareKilometres(from.box);
    // Checked before the limit: a saved area is not checked as a box until here, and no size is not a small one.
    if (!areaBoxSchema.safeParse(from.box).success || !Number.isFinite(size) || size <= 0) {
      throw new BadRequestException("This is not a box an area can have");
    }
    if (size > maxAreaSquareKilometres) {
      throw new BadRequestException(
        `This area would be ${areaSize(from.box)}, above the ${String(maxAreaSquareKilometres)} km² limit for an area`,
      );
    }
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    // An ordinary area, as the workspace creates one: shown, and numbered when it has no name.
    const area = await this.areas.create(context.userId, context.versionId, {
      ...(from.name !== undefined && { name: from.name }),
      box: from.box,
    });
    return {
      output:
        `Created the area "${area.name}", ${areaSize(area.box)}. The workspace opens it for the user when ` +
        "they are watching this answer, so their next question is about it.",
      createdAreaId: area.id,
    };
  }

  /** The user's saved area of that name: its box, and its name unless another was given. */
  private async fromSaved(
    userId: string,
    wanted: string,
    name: string | undefined,
  ): Promise<{ name: string; box: AreaBox }> {
    const named = await this.savedAreas.findByName(userId, wanted.trim());
    const [saved] = named;
    if (!saved) {
      const { items } = await this.savedAreas.list(userId, { limit: namesToldOf, offset: 0 });
      const names = items.map((candidate) => `"${candidate.name}"`).join(", ") || "none";
      throw new BadRequestException(`You have no saved area named "${wanted}". Your saved areas: ${names}`);
    }
    if (named.length > 1) {
      const candidates = named.map((candidate) => `"${candidate.name}" (${areaSize(candidate.area)})`).join(", ");
      throw new BadRequestException(
        `You have ${String(named.length)} saved areas named "${wanted}": ${candidates}. ` +
          "Ask the user to rename one, or for its coordinates",
      );
    }
    return { name: name ?? saved.name, box: saved.area };
  }
}
