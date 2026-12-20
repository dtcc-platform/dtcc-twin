import type { AreaBox, CreateAreaBody } from "@repo/contracts";
import { useMutationState } from "@tanstack/react-query";
import type { ExpressionSpecification } from "maplibre-gl";
import { useEffect } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import { areaMutations } from "@/api/areas";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { keepFillsBelow } from "./keep-fills-below.ts";

const dtccPurple = "#7052eb";
const isOpen: ExpressionSpecification = ["boolean", ["get", "open"], false];

/** The open version's shown areas on the map, the open one stronger than the rest, and any being saved. */
export function AreaBoxes() {
  const map = useMap().current?.getMap();
  const { areas, area: open } = useOpenArea();
  const saving = useMutationState({
    filters: { mutationKey: areaMutations.create().mutationKey, status: "pending" },
    select: (mutation) => (mutation.state.variables as { body: CreateAreaBody }).body.box,
  });
  const boxes = [
    ...areas.filter((area) => area.visible).map((area) => toFeature(area.box, area.id === open?.id)),
    ...saving.map((box) => toFeature(box, true)),
  ];

  // The map's layer order lives outside React.
  useEffect(() => {
    if (!map) return;
    return keepFillsBelow(map);
  }, [map]);

  return (
    <Source id="areas" type="geojson" data={{ type: "FeatureCollection", features: boxes }}>
      <Layer
        id="areas-fill"
        type="fill"
        paint={{ "fill-color": dtccPurple, "fill-opacity": ["case", isOpen, 0.2, 0.06] }}
      />
      <Layer
        id="areas-outline"
        type="line"
        paint={{ "line-color": dtccPurple, "line-width": 2, "line-opacity": ["case", isOpen, 1, 0.45] }}
      />
    </Source>
  );
}

function toFeature({ west, south, east, north }: AreaBox, open: boolean): GeoJSON.Feature {
  return {
    type: "Feature",
    properties: { open },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  };
}
