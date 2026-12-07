import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { DelayedError, type Job } from "bullmq";
import { chatJobsQueue, checkEveryMs, type ChatJobCheck } from "./chat-jobs.queue.js";
import { ChatsService } from "./chats.service.js";

// A check that posts a result runs a model turn, so several chats are served at once.
const concurrency = 4;

/** Posts a job's result in its chat once the job has finished; until then the check goes back in the queue. */
@Processor(chatJobsQueue, { concurrency, autorun: false })
export class ChatJobsProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(ChatJobsProcessor.name);

  constructor(private readonly chats: ChatsService) {
    super();
  }

  // Started here, once Valkey answers, instead of by BullMQ: a worker that runs before it has a
  // connection never finishes closing, and the app must shut down without Valkey as it boots without it.
  onApplicationBootstrap(): void {
    void this.worker
      .waitUntilReady()
      .then(() => this.worker.run())
      .catch((error: unknown) => {
        this.logger.error(`The chat jobs worker stopped: ${error instanceof Error ? error.message : String(error)}`);
      });
  }

  async process(job: Job<ChatJobCheck>, token?: string): Promise<void> {
    if (await this.chats.reportFinished(job.data)) return;

    await job.moveToDelayed(Date.now() + checkEveryMs, token);
    // Tells the worker the job was moved, so it neither completes nor fails it.
    throw new DelayedError();
  }
}
