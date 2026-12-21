import { setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useState, type ReactNode } from "react";
import { Map, type MapProps } from "react-map-gl/maplibre";
import { authQueries } from "@/api/auth";
import { api, apiBaseUrl } from "@/api/client/api-client";
import { isApiUrl } from "@/api/client/api-url";
import { queryClient } from "@/api/client/query-client";
import { useTheme } from "@/hooks/use-theme";
import { HidePointsOfInterest } from "./hide-points-of-interest";

// trap: MapLibre looks for its worker next to its own module, which Vite's bundling moves; hand it the bundled worker.
setWorkerUrl(workerUrl);

// MapLibre fetches a result's image itself, outside `api`: an expired login would only fail it, so a call through
// `api` renews the login first, and the cookies go to an API on another origin only when asked for.
const transformRequest: MapProps["transformRequest"] = (url) => {
  if (!isApiUrl(url, apiBaseUrl, window.location.href)) return { url };
  const withCookies = { url, credentials: "include" } as const;
  // Nobody logged in, viewing a case study: there is no login to renew.
  if (queryClient.getQueryData(authQueries.me().queryKey) === null) return withCookies;
  return api.get("/auth/me").then(
    () => withCookies,
    () => withCookies,
  );
};

const mapStyles = {
  light: "https://tiles.openfreemap.org/styles/bright",
  dark: "https://tiles.openfreemap.org/styles/fiord",
};
const chalmersView = { longitude: 11.975, latitude: 57.689, zoom: 13 };

/** The map's id under the workspace's `MapProvider`, for code outside the map: `useMap()[workspaceMapId]`. */
export const workspaceMapId = "workspace";

/** The full-screen map the workspace is built on; its children render inside the map once it has loaded. */
export function MapView({ children }: { children?: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const theme = useTheme();

  return (
    <Map
      id={workspaceMapId}
      initialViewState={chalmersView}
      mapStyle={mapStyles[theme]}
      transformRequest={transformRequest}
      onLoad={() => {
        setLoaded(true);
      }}
    >
      <HidePointsOfInterest />
      {loaded && children}
    </Map>
  );
}
