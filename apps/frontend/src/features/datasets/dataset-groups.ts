import type { Dataset } from "@repo/contracts";

/** The catalogue's groups, in the order the panel shows them, with the Datasets each holds by name. */
const groups = [
  {
    title: "Building & 3D city",
    names: [
      "building_footprints",
      "buildings",
      "city",
      "city_flat_mesh",
      "city_surface_mesh",
      "city_volume_mesh",
      "point_cloud",
      "orthophoto",
    ],
  },
  { title: "Terrain & nature", names: ["terrain_surface_mesh", "trees", "hydrology"] },
  {
    title: "Environment & Climate",
    names: ["air_quality", "air_quality_field", "weather", "ocean", "urban_heat_simulation", "urban_wind_simulation"],
  },
  { title: "Public transport", names: ["buses", "ferries", "metros", "trains", "trams", "transit_vehicles"] },
  { title: "Street & mobility", names: ["roads", "space_syntax", "traffic_simulation"] },
  { title: "Population & Statistics", names: ["deso"] },
];

export type DatasetGroup = { title: string; datasets: Dataset[] };

/** The Datasets in their groups, keeping their order; one no group names goes to Others, last. Empty groups are left out. */
export function groupDatasets(datasets: Dataset[]): DatasetGroup[] {
  const grouped = groups.map(({ title, names }) => ({
    title,
    datasets: datasets.filter((dataset) => names.includes(dataset.name)),
  }));
  const known = new Set(groups.flatMap(({ names }) => names));
  grouped.push({ title: "Others", datasets: datasets.filter((dataset) => !known.has(dataset.name)) });
  return grouped.filter((group) => group.datasets.length > 0);
}
