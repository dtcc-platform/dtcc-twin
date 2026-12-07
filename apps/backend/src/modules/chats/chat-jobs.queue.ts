import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import type { Queue } from "bullmq";
import { ChatsRepository } from "./chats.repository.js";

export const chatJobsQueue = "chat-jobs";

// How long a check waits before it runs, and before it runs again for a job that has not finished.
export const checkEveryMs = 5000;

/** A job a chat started and has not told its user about yet. */
export type ChatJobCheck = { chatId: string; userId: string; jobId: string };

/** Queues the checks that post a chat's job results once the jobs finish. */
@Injectable()
export class ChatJobsQueue implements OnApplicationBootstrap {
  private readonly logger = new Logger(ChatJobsQueue.name);

  constructor(
    @InjectQueue(chatJobsQueue) private readonly queue: Queue<ChatJobCheck>,
    private readonly repository: ChatsRepository,
  ) {}

  // Valkey keeps nothing across a restart; the database does. The read is awaited, the queuing is not:
  // the app boots without Valkey, and the checks are queued once it is reachable.
  async onApplicationBootstrap(): Promise<void> {
    void this.watchAll(await this.unreported());
  }

  /** Queues a check for `check.jobId`. Never throws: a job whose check is lost is told at the chat's next question. */
  async watch(check: ChatJobCheck): Promise<void> {
    try {
      await this.add(check);
    } catch (error) {
      this.logger.warn(`Queuing the check of job ${check.jobId} failed: ${messageOf(error)}`);
    }
  }

  /** Queues a check for every job still to be told. */
  async restore(): Promise<void> {
    await this.watchAll(await this.unreported());
  }

  private async watchAll(checks: ChatJobCheck[]): Promise<void> {
    for (const check of checks) await this.watch(check);
  }

  private async unreported(): Promise<ChatJobCheck[]> {
    try {
      return await this.repository.findUnreportedJobs();
    } catch (error) {
      this.logger.warn(`Reading the unreported jobs failed: ${messageOf(error)}`);
      return [];
    }
  }

  private async add(check: ChatJobCheck): Promise<void> {
    await this.queue.add("check", check, {
      // One check per chat and job: adding it again while it is queued does nothing.
      jobId: `${check.chatId}_${check.jobId}`,
      delay: checkEveryMs,
      removeOnComplete: true,
      removeOnFail: true,
    });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
