import { savedAreaQueries } from "@/api/saved-areas";

/** The saved areas a new area's box can be taken from: the newest 100, the backend's largest page. */
export function savedAreaChoices() {
  return savedAreaQueries.list({ limit: 100 });
}
