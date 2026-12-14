import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, Worker } from "bullmq";
import { Valkey } from "iovalkey";
import type { Env } from "../../config/env.schema.js";
import { maxAttemptsPerTurn, turnTimings } from "./chats.constants.js";
import { ChatsRepository } from "./chats.repository.js";
import { TurnRunner } from "./turn-runner.js";

// A waiting turn holds a place without using the processor, so this is no cap on answers at once.
const concurrency = 50;
// After boot, not during it: a query of the app's own while it starts takes a pool connection that
// database.e2e-spec.ts expects not to exist.
const firstSweepAfterMs = 1_000;
const sweepEveryMs = 60_000;

type Task = { turnId: string };

/**
 * Drives turns to their end in the background. Postgres is the source of truth and Valkey may lose everything:
 * a task carries only the turn's id, and turns that have not ended are added again a second after boot and every minute.
 */
@Injectable()
export class TurnQueue implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TurnQueue.name);
  // Its own connection: BullMQ's blocking reads need retries without a limit, which the shared client forbids.
  private readonly connection: Valkey;
  private readonly queue: Queue<Task>;
  private readonly worker: Worker<Task>;
  private firstSweep: NodeJS.Timeout | undefined;
  private sweeper: NodeJS.Timeout | undefined;

  constructor(
    config: ConfigService<Env, true>,
    private readonly repository: ChatsRepository,
    private readonly runner: TurnRunner,
  ) {
    this.connection = new Valkey(config.get("VALKEY_URL", { infer: true }), { maxRetriesPerRequest: null });
    this.connection.on("error", (error: Error) => {
      this.logger.error(`Valkey connection error: ${error.message}`);
    });
    // Named after the database: a task only means something next to that database's rows.
    const name = `chat-turns-${new URL(config.get("DATABASE_URL", { infer: true })).pathname.slice(1)}`;
    this.queue = new Queue<Task>(name, { connection: this.connection });
    this.worker = new Worker<Task>(name, (task) => this.runner.run(task.data.turnId), {
      connection: this.connection,
      concurrency,
    });
    // Without a listener, an error event, such as Valkey going away, would crash the process.
    const logError = (error: Error): void => {
      this.logger.error(`Turn queue error: ${error.message}`);
    };
    this.queue.on("error", logError);
    this.worker.on("error", logError);
    // Every start that threw, whether or not the queue tries the turn again.
    this.worker.on("failed", (task, error) => {
      this.logger.error(`Turn ${task?.data.turnId ?? "unknown"} broke off: ${error.message}`, error.stack);
    });
  }

  /** Adds the turn's task. Not awaited by callers: without Valkey it waits, and the sweep covers a lost one. */
  add(turnId: string): void {
    this.queue
      .add(
        "turn",
        { turnId },
        {
          // The turn's id is the task's id, so adding a turn that is already waiting changes nothing.
          jobId: turnId,
          removeOnComplete: true,
          removeOnFail: true,
          // A start that throws is tried again by the queue. Its count only stops the tries: the turn's own
          // `attempts` decides when it is given up, and a turn the queue drops is found again by the sweep.
          attempts: maxAttemptsPerTurn,
          backoff: { type: "exponential", delay: turnTimings.retryDelayMs },
        },
      )
      .catch((error: unknown) => {
        this.logger.error(`Adding turn ${turnId} to the queue failed: ${String(error)}`);
      });
  }

  onApplicationBootstrap(): void {
    this.firstSweep = setTimeout(() => void this.sweep(), firstSweepAfterMs);
    this.firstSweep.unref();
    this.sweeper = setInterval(() => void this.sweep(), sweepEveryMs);
    this.sweeper.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearTimeout(this.firstSweep);
    clearInterval(this.sweeper);
    // Forced: a turn still running is cut off by the runner and starts again at the next boot.
    const closed = Promise.all([this.worker.close(true), this.queue.close()]).catch(() => undefined);
    // Closing waits for a connection, so without one it would hold the shutdown for good.
    if (this.connection.status === "ready") await closed;
    this.connection.disconnect();
  }

  /** Adds every turn that has not ended to the queue again, taking back those an earlier run left behind. */
  async sweep(): Promise<void> {
    try {
      const turnIds = await this.repository.requeueUnfinishedTurns((turnId) => this.runner.isRunning(turnId));
      for (const turnId of turnIds) this.add(turnId);
    } catch (error) {
      this.logger.error(`Looking for unfinished turns failed: ${String(error)}`);
    }
  }
}
