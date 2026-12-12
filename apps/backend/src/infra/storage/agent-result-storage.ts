import { randomUUID } from "node:crypto";
import { createReadStream, type ReadStream } from "node:fs";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../../config/env.schema.js";

/**
 * Stores the files the agent makes, one per key, in a folder of their own under PACKAGE_STORAGE_DIR: on the same
 * volume as the job packages, and apart from them.
 */
@Injectable()
export class AgentResultStorage {
  private readonly directory: string;

  constructor(config: ConfigService<Env, true>) {
    this.directory = join(resolve(config.get("PACKAGE_STORAGE_DIR", { infer: true })), "agent-results");
  }

  /** Writes `content` under `key`; a partial write is never visible under `key`. */
  async save(key: string, content: Uint8Array): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const path = this.pathOf(key);
    const partial = `${path}.${randomUUID()}.partial`;
    try {
      await writeFile(partial, content);
      await rename(partial, path);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  }

  /** The file stored under `key`, or null when there is none. */
  async open(key: string): Promise<ReadStream | null> {
    const path = this.pathOf(key);
    try {
      await access(path);
    } catch {
      return null;
    }
    return createReadStream(path);
  }

  /** Removes the file under `key`, if there is one. */
  async remove(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  private pathOf(key: string): string {
    return join(this.directory, key);
  }
}
