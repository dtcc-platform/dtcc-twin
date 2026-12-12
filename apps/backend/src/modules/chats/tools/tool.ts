import type { Area, Job } from "@repo/contracts";
import type { z } from "zod";
import type { StartedByTurn } from "../chat-turns.table.js";

/**
 * What every tool is handed besides its input. The loop fills it from the question as it was sent, so the model
 * cannot change whose data a tool reaches or where it acts.
 */
export type ToolContext = {
  userId: string;
  chatId: string;
  turnId: string;
  projectId: string | null;
  versionId: string | null;
  areaId: string | null;
  areaName: string | null;
  /** Raised when the chat is deleted or the backend shuts down. */
  signal: AbortSignal;
  /** Which start of the turn this is: above 1 when the turn was cut off and starts again. */
  attempt: number;
  /** The jobs the turn has started, each with the start of the turn that last asked for it. */
  startedJobs(): Promise<StartedByTurn[]>;
  /** Records a job as asked for in this start of the turn: one just started, or one an earlier start left. */
  jobStarted(jobId: string): Promise<void>;
  /**
   * The one way a tool gets an area: the open area, or the open version's area of that name. Throws what the
   * model is to be told when there is none. Nothing outside the open version can be reached through it.
   */
  area(name?: string): Promise<Area>;
};

/** The line shown while the tool runs. `subject` names a run the user may have to wait for, such as "Buildings". */
export type ToolLabel = { text: string; subject?: string };

/** What goes back to the model: anything that can be written as JSON. */
export type ToolResult = { output: unknown };

/**
 * A job for the loop to wait on; `about` says what it holds, such as `buildings on "Centrum"`. `reused` when the
 * call started nothing and the job is an earlier one that asked for the same.
 */
export type StartedJob = { job: Job; about: string; reused?: boolean };

/**
 * An ability the model can call that is not a Dataset. To add one: a class like this, and a line in `tools.ts`.
 * When to use it belongs in `description`; the fixed text holds only rules that span tools.
 */
export type Tool<Input = unknown> = {
  /** Letters, digits and underscores: what every provider accepts. */
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodType<Input>;
  label(input: Input, context: ToolContext): ToolLabel;
  /**
   * Does the work, or starts a job that does. An HTTP exception thrown here is a refusal, and its message goes
   * back to the model; anything else thrown is a failure, logged and reported without detail.
   */
  execute(input: Input, context: ToolContext): Promise<ToolResult | StartedJob>;
  /** For a tool that starts jobs: what the model gets once its job has completed. */
  completed?(job: Job, started: StartedJob, context: ToolContext): Promise<ToolResult>;
};
