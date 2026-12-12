import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { nextLayerColor, type CreateLayerBody, type Layer, type UpdateLayerBody } from "@repo/contracts";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../../infra/database/database.js";
import { areaOwnedBy } from "../areas/areas.repository.js";
import { areas } from "../areas/areas.table.js";
import { touchVersion } from "../versions/versions.repository.js";
import { layers } from "./layers.table.js";

@Injectable()
export class LayersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Undefined when the area isn't the user's. */
  async findPage(
    userId: string,
    areaId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: Layer[]; total: number } | undefined> {
    const area = await this.db.$count(areas, and(eq(areas.id, areaId), areaOwnedBy(this.db, userId)));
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

  async findById(userId: string, id: string): Promise<Layer | undefined> {
    const [row] = await this.db
      .select()
      .from(layers)
      .where(and(eq(layers.id, id), layerOwnedBy(this.db, userId)));
    return row && toLayer(row);
  }

  /** The area's layer that shows the job, the first added when there are several. */
  async findByJob(userId: string, areaId: string, jobId: string): Promise<Layer | undefined> {
    const [row] = await this.db
      .select()
      .from(layers)
      .where(and(eq(layers.areaId, areaId), eq(layers.jobId, jobId), layerOwnedBy(this.db, userId)))
      .orderBy(asc(layers.createdAt), asc(layers.id))
      .limit(1);
    return row && toLayer(row);
  }

  /** The area's layer that shows the agent result, the first added when there are several. */
  async findByAgentResult(userId: string, areaId: string, agentResultId: string): Promise<Layer | undefined> {
    const [row] = await this.db
      .select()
      .from(layers)
      .where(and(eq(layers.areaId, areaId), eq(layers.agentResultId, agentResultId), layerOwnedBy(this.db, userId)))
      .orderBy(asc(layers.createdAt), asc(layers.id))
      .limit(1);
    return row && toLayer(row);
  }

  /** Undefined when the area isn't the user's. Without a color, the layer gets the palette's next for the area. */
  async insert(userId: string, areaId: string, values: CreateLayerBody): Promise<Layer | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchAreaVersion(tx, userId, areaId))) return undefined;
      const color = values.color ?? nextLayerColor(await colorsIn(tx, areaId));
      const [row] = await tx
        .insert(layers)
        .values({ areaId, ...values, color })
        .returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toLayer(row);
    });
  }

  async update(userId: string, id: string, changes: UpdateLayerBody): Promise<Layer | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(userId, id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(layers)
        .set(changes)
        .where(and(eq(layers.id, id), layerOwnedBy(tx, userId)))
        .returning();
      if (!row) return undefined;
      await touchAreaVersion(tx, userId, row.areaId);
      return toLayer(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(layers)
        .where(and(eq(layers.id, id), layerOwnedBy(tx, userId)))
        .returning({ areaId: layers.areaId });
      if (!row) return false;
      await touchAreaVersion(tx, userId, row.areaId);
      return true;
    });
  }
}

function layerOwnedBy(db: Database | Transaction, userId: string): SQL {
  return inArray(layers.areaId, db.select({ id: areas.id }).from(areas).where(areaOwnedBy(db, userId)));
}

async function colorsIn(tx: Transaction, areaId: string): Promise<string[]> {
  const rows = await tx.select({ color: layers.color }).from(layers).where(eq(layers.areaId, areaId));
  return rows.map((row) => row.color);
}

async function touchAreaVersion(tx: Transaction, userId: string, areaId: string): Promise<boolean> {
  const [area] = await tx.select({ versionId: areas.versionId }).from(areas).where(eq(areas.id, areaId));
  return area ? touchVersion(tx, userId, area.versionId) : false;
}

function toLayer(row: typeof layers.$inferSelect): Layer {
  return {
    id: row.id,
    areaId: row.areaId,
    jobId: row.jobId,
    agentResultId: row.agentResultId,
    name: row.name,
    visible: row.visible,
    opacity: row.opacity,
    color: row.color,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
