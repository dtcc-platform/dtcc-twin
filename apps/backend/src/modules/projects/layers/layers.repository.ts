import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { CreateLayerBody, Layer } from "@repo/contracts";
import { and, asc, eq } from "drizzle-orm";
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

  /** Undefined when the area isn't the user's. */
  async insert(userId: string, areaId: string, values: CreateLayerBody): Promise<Layer | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchAreaVersion(tx, userId, areaId))) return undefined;
      const [row] = await tx
        .insert(layers)
        .values({ areaId, ...values })
        .returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toLayer(row);
    });
  }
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
    name: row.name,
    visible: row.visible,
    opacity: row.opacity,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
