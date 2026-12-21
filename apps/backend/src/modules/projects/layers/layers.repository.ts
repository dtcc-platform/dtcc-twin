import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { nextLayerColor, type CreateLayerBody, type Layer, type UpdateLayerBody } from "@repo/contracts";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../../infra/database/database.js";
import { areaReachableBy } from "../areas/areas.repository.js";
import { areas } from "../areas/areas.table.js";
import { anyCaseStudy, type Caller } from "../caller.js";
import { touchVersion, versionReachableBy } from "../versions/versions.repository.js";
import { versions } from "../versions/versions.table.js";
import { layers } from "./layers.table.js";

@Injectable()
export class LayersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Undefined when the caller doesn't reach the area. */
  async findPage(
    caller: Caller,
    areaId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: Layer[]; total: number } | undefined> {
    const area = await this.db.$count(areas, and(eq(areas.id, areaId), areaReachableBy(this.db, caller)));
    if (area === 0) return undefined;
    const inArea = eq(layers.areaId, areaId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(layers)
        .where(inArea)
        .orderBy(asc(layers.createdAt), asc(layers.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(layers, inArea),
    ]);
    return { items: rows.map(toLayer), total };
  }

  async findCaseStudyIdsByJob(jobId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ id: versions.projectId })
      .from(layers)
      .innerJoin(areas, eq(areas.id, layers.areaId))
      .innerJoin(versions, eq(versions.id, areas.versionId))
      .where(and(eq(layers.jobId, jobId), versionReachableBy(this.db, anyCaseStudy)));
    return rows.map((row) => row.id);
  }

  async findCaseStudyJobIds(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ jobId: layers.jobId })
      .from(layers)
      .where(layerReachableBy(this.db, anyCaseStudy));
    return rows.map((row) => row.jobId);
  }

  async findById(caller: Caller, id: string): Promise<Layer | undefined> {
    const [row] = await this.db
      .select()
      .from(layers)
      .where(and(eq(layers.id, id), layerReachableBy(this.db, caller)));
    return row && toLayer(row);
  }

  /** Undefined when the caller doesn't reach the area. Without a color, the layer gets the palette's next for the area. */
  async insert(caller: Caller, areaId: string, values: CreateLayerBody): Promise<Layer | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchAreaVersion(tx, caller, areaId))) return undefined;
      const color = values.color ?? nextLayerColor(await colorsIn(tx, areaId));
      const [row] = await tx
        .insert(layers)
        .values({ areaId, ...values, color })
        .returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toLayer(row);
    });
  }

  async update(caller: Caller, id: string, changes: UpdateLayerBody): Promise<Layer | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(caller, id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(layers)
        .set(changes)
        .where(and(eq(layers.id, id), layerReachableBy(tx, caller)))
        .returning();
      if (!row) return undefined;
      await touchAreaVersion(tx, caller, row.areaId);
      return toLayer(row);
    });
  }

  async delete(caller: Caller, id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(layers)
        .where(and(eq(layers.id, id), layerReachableBy(tx, caller)))
        .returning({ areaId: layers.areaId });
      if (!row) return false;
      await touchAreaVersion(tx, caller, row.areaId);
      return true;
    });
  }
}

function layerReachableBy(db: Database | Transaction, caller: Caller): SQL {
  return inArray(layers.areaId, db.select({ id: areas.id }).from(areas).where(areaReachableBy(db, caller)));
}

async function colorsIn(tx: Transaction, areaId: string): Promise<string[]> {
  const rows = await tx.select({ color: layers.color }).from(layers).where(eq(layers.areaId, areaId));
  return rows.map((row) => row.color);
}

async function touchAreaVersion(tx: Transaction, caller: Caller, areaId: string): Promise<boolean> {
  const [area] = await tx.select({ versionId: areas.versionId }).from(areas).where(eq(areas.id, areaId));
  return area ? touchVersion(tx, caller, area.versionId) : false;
}

function toLayer(row: typeof layers.$inferSelect): Layer {
  return {
    id: row.id,
    areaId: row.areaId,
    jobId: row.jobId,
    name: row.name,
    visible: row.visible,
    opacity: row.opacity,
    color: row.color,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
