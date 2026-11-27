import type { Area } from "@repo/contracts";
import type { ExpressionSpecification } from "maplibre-gl";
import { Layer, Source } from "react-map-gl/maplibre";
import { useOpenArea } from "@/features/workspace/use-open-area";

const dtccPurple = "#5038c2";
const isOpen: ExpressionSpecification = ["boolean", ["get", "open"], false];

/** The open version's shown areas on the map, the open one stronger than the rest. */
export function AreaBoxes() {
  const { areas, area: open } = useOpenArea();

  return (
    <Source id="areas" type="geojson" data={toFeatures(areas, open?.id)}>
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

function toFeatures(areas: Area[], openId: string | undefined): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: areas
      .filter((area) => area.visible)
      .map(({ id, box: { west, south, east, north } }) => ({
        type: "Feature",
        properties: { open: id === openId },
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
      })),
  };
}
