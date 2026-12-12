import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { Area, CreateAreaBody, UpdateAreaBody } from "@repo/contracts";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../../infra/database/database.js";
import { defaultName } from "../default-name.js";
import type { Caller } from "../projects.repository.js";
import { touchVersion, versionReachableBy } from "../versions/versions.repository.js";
import { versions } from "../versions/versions.table.js";
import { areas } from "./areas.table.js";

@Injectable()
export class AreasRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Undefined when the caller doesn't reach the version. */
  async findPage(
    caller: Caller,
    versionId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: Area[]; total: number } | undefined> {
    const version = await this.db.$count(
      versions,
      and(eq(versions.id, versionId), versionReachableBy(this.db, caller)),
    );
    if (version === 0) return undefined;
    const inVersion = eq(areas.versionId, versionId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(areas)
        .where(inVersion)
        .orderBy(asc(areas.createdAt), asc(areas.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(areas, inVersion),
    ]);
    return { items: rows.map(toArea), total };
  }

  async findById(caller: Caller, id: string): Promise<Area | undefined> {
    const [row] = await this.db
      .select()
      .from(areas)
      .where(and(eq(areas.id, id), areaReachableBy(this.db, caller)));
    return row && toArea(row);
  }

  /** Undefined when the caller doesn't reach the version. Without a name, the area gets the version's next default one. */
  async insert(caller: Caller, versionId: string, { name, box }: CreateAreaBody): Promise<Area | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchVersion(tx, caller, versionId))) return undefined;
      const areaName = name ?? defaultName("Area", await namesIn(tx, versionId));
      const [row] = await tx
        .insert(areas)
        .values({ versionId, name: areaName, ...box })
        .returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toArea(row);
    });
  }

  async update(caller: Caller, id: string, changes: UpdateAreaBody): Promise<Area | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(caller, id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(areas)
        .set(changes)
        .where(and(eq(areas.id, id), areaReachableBy(tx, caller)))
        .returning();
      if (!row) return undefined;
      await touchVersion(tx, caller, row.versionId);
      return toArea(row);
    });
  }

  async delete(caller: Caller, id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(areas)
        .where(and(eq(areas.id, id), areaReachableBy(tx, caller)))
        .returning({ versionId: areas.versionId });
      if (!row) return false;
      await touchVersion(tx, caller, row.versionId);
      return true;
    });
  }
}

/** Areas in the projects the caller reaches. */
export function areaReachableBy(db: Database | Transaction, caller: Caller): SQL {
  return inArray(areas.versionId, db.select({ id: versions.id }).from(versions).where(versionReachableBy(db, caller)));
}

async function namesIn(tx: Transaction, versionId: string): Promise<string[]> {
  const rows = await tx.select({ name: areas.name }).from(areas).where(eq(areas.versionId, versionId));
  return rows.map((row) => row.name);
}

function toArea(row: typeof areas.$inferSelect): Area {
  return {
    id: row.id,
    versionId: row.versionId,
    name: row.name,
    box: { west: row.west, south: row.south, east: row.east, north: row.north },
    visible: row.visible,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
