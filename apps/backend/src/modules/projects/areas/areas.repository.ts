import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { Area, CreateAreaBody, UpdateAreaBody } from "@repo/contracts";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../../infra/database/database.js";
import { defaultName } from "../default-name.js";
import { touchVersion, versionOwnedBy } from "../versions/versions.repository.js";
import { versions } from "../versions/versions.table.js";
import { areas } from "./areas.table.js";

@Injectable()
export class AreasRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Undefined when the version isn't the user's. */
  async findPage(
    userId: string,
    versionId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: Area[]; total: number } | undefined> {
    const version = await this.db.$count(versions, and(eq(versions.id, versionId), versionOwnedBy(this.db, userId)));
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

  async findById(userId: string, id: string): Promise<Area | undefined> {
    const [row] = await this.db
      .select()
      .from(areas)
      .where(and(eq(areas.id, id), areaOwnedBy(this.db, userId)));
    return row && toArea(row);
  }

  /** Undefined when the version isn't the user's. Without a name, the area gets the version's next default one. */
  async insert(userId: string, versionId: string, { name, box }: CreateAreaBody): Promise<Area | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchVersion(tx, userId, versionId))) return undefined;
      const areaName = name ?? defaultName("Area", await namesIn(tx, versionId));
      const [row] = await tx
        .insert(areas)
        .values({ versionId, name: areaName, ...box })
        .returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toArea(row);
    });
  }

  async update(userId: string, id: string, changes: UpdateAreaBody): Promise<Area | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(userId, id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(areas)
        .set(changes)
        .where(and(eq(areas.id, id), areaOwnedBy(tx, userId)))
        .returning();
      if (!row) return undefined;
      await touchVersion(tx, userId, row.versionId);
      return toArea(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(areas)
        .where(and(eq(areas.id, id), areaOwnedBy(tx, userId)))
        .returning({ versionId: areas.versionId });
      if (!row) return false;
      await touchVersion(tx, userId, row.versionId);
      return true;
    });
  }
}

/** Areas in the user's projects. */
export function areaOwnedBy(db: Database | Transaction, userId: string): SQL {
  return inArray(areas.versionId, db.select({ id: versions.id }).from(versions).where(versionOwnedBy(db, userId)));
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
