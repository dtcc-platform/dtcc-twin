import type { Dataset } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { groupDatasets } from "./dataset-groups.ts";

const dataset = (name: string) => ({ name }) as Dataset;

describe("groupDatasets", () => {
  it("puts each Dataset in its group, in the groups' order, an unknown one in Others last, and drops empty groups", () => {
    const groups = groupDatasets([dataset("smoke"), dataset("deso"), dataset("buses"), dataset("city")]);

    expect(groups.map(({ title, datasets }) => [title, datasets.map(({ name }) => name)])).toEqual([
      ["Building & 3D city", ["city"]],
      ["Public transport", ["buses"]],
      ["Population & Statistics", ["deso"]],
      ["Others", ["smoke"]],
    ]);
  });
});
