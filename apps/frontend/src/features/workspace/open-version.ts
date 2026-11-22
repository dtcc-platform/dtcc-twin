import type { Version } from "@repo/contracts";
import type { Lookup } from "./open-project.ts";

/** Where the open version can come from, within the open project's versions. */
export type VersionSources = {
  linkedId: string | undefined;
  /** From the user's settings; null when none is remembered. */
  rememberedId: Lookup<string | null>;
  versions: Lookup<Version[]>;
};

export type OpenVersion =
  { status: "pending" } | { status: "unavailable" } | { status: "none" } | { status: "open"; version: Version };

/** The version the address names, else the one the user last opened, else the most recently edited one. */
export function openVersion({ linkedId, rememberedId, versions }: VersionSources): OpenVersion {
  if (versions.status === "pending") return { status: "pending" };
  if (versions.status === "error") return { status: "unavailable" };
  const linked = versions.data.find((version) => version.id === linkedId);
  if (linked) return { status: "open", version: linked };
  if (rememberedId.status === "pending") return { status: "pending" };
  const remembered =
    rememberedId.status === "success" ? versions.data.find((version) => version.id === rememberedId.data) : undefined;
  if (remembered) return { status: "open", version: remembered };
  const latest = versions.data.reduce<Version | undefined>(
    (best, version) => (best && best.updatedAt >= version.updatedAt ? best : version),
    undefined,
  );
  return latest ? { status: "open", version: latest } : { status: "none" };
}
