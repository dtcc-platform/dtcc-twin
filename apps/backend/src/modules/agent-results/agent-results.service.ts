import type { Readable } from "node:stream";
import { Injectable, NotFoundException } from "@nestjs/common";
import type { AgentResult, AgentResultFormat, AgentResultPage, OffsetPaginationQuery } from "@repo/contracts";
import { AgentResultStorage } from "../../infra/storage/agent-result-storage.js";
import { AgentResultsRepository, type NewAgentResult } from "./agent-results.repository.js";

export type AgentResultFile = { content: Readable; fileName: string; mediaType: string };

const mediaTypes: Record<AgentResultFormat, string> = {
  geojson: "application/geo+json",
  csv: "text/csv",
  pdf: "application/pdf",
  png: "image/png",
};

/** The files the agent made for a user: each a row and a file, kept apart from jobs and outliving their chat. */
@Injectable()
export class AgentResultsService {
  constructor(
    private readonly repository: AgentResultsRepository,
    private readonly storage: AgentResultStorage,
  ) {}

  async list(userId: string, { limit, offset }: OffsetPaginationQuery): Promise<AgentResultPage> {
    return { ...(await this.repository.findPage(userId, limit, offset)), limit, offset };
  }

  /** What the user's chat has made, oldest first. */
  listOfChat(userId: string, chatId: string): Promise<AgentResult[]> {
    return this.repository.findByChat(userId, chatId);
  }

  /** The user's agent result, or undefined: an id may as well be a job's. */
  find(userId: string, id: string): Promise<AgentResult | undefined> {
    return this.repository.findById(userId, id);
  }

  async exists(userId: string, id: string): Promise<boolean> {
    return (await this.repository.findById(userId, id)) !== undefined;
  }

  /** Stores a file the agent made: the file first, then its row, so no row is ever without its file. */
  async create(userId: string, values: Omit<NewAgentResult, "size">, content: Uint8Array): Promise<AgentResult> {
    const id = await this.repository.newId();
    const key = `${id}.${values.format}`;
    await this.storage.save(key, content);
    try {
      return await this.repository.insert(userId, id, { ...values, size: content.length });
    } catch (error) {
      await this.storage.remove(key);
      throw error;
    }
  }

  async file(userId: string, id: string): Promise<AgentResultFile> {
    const result = await this.repository.findById(userId, id);
    if (!result) throw new NotFoundException(`Agent result ${id} not found`);
    const content = await this.storage.open(keyOf(result));
    if (!content) throw new Error(`The file of agent result ${id} is missing from storage`);
    return { content, fileName: `${fileNameOf(result.title)}.${result.format}`, mediaType: mediaTypes[result.format] };
  }
}

function keyOf({ id, format }: AgentResult): string {
  return `${id}.${format}`;
}

/** The title as a file's name: its letters, digits, spaces and dashes; "result" when nothing of it is left. */
function fileNameOf(title: string): string {
  return title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "result";
}
