import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { AreasService } from "../../projects/areas/areas.service.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z
  .strictObject({
    area: z.string().optional().describe("The name of the area of the open version. Leave out for the open area."),
    name: z.string().trim().min(1).max(100).optional().describe("Its new name."),
    shown: z.boolean().optional().describe("True to show the area on the map, false to hide it."),
  })
  .refine((value) => value.name !== undefined || value.shown !== undefined, {
    message: "Give a new name, whether it is shown, or both",
  });
type Input = z.infer<typeof input>;

@Injectable()
export class UpdateAreaTool implements Tool<Input> {
  readonly name = "update_area";
  readonly description =
    "Renames an area of the open version, or shows or hides it on the map. Use it when the user asks. It removes " +
    "nothing: an area is deleted by the user, in the Areas list.";
  readonly input = input;

  constructor(private readonly areas: AreasService) {}

  label(): ToolLabel {
    return { text: "Changing an area" };
  }

  async execute({ area: areaName, name, shown }: Input, context: ToolContext): Promise<ToolResult> {
    const area = await context.area(areaName);
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    await this.areas.update(context.userId, area.id, {
      ...(name !== undefined && { name }),
      ...(shown !== undefined && { visible: shown }),
    });
    const said = [
      ...(name === undefined ? [] : [`now named "${name}"`]),
      ...(shown === undefined ? [] : [shown ? "shown" : "hidden. Nothing was removed"]),
    ];
    return { output: `The area "${area.name}" is ${said.join(". It is ")}.` };
  }
}
