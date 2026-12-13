import type { Area, Job, Offer } from "@repo/contracts";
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
  /** The open version's areas, the only ones a tool acts on; none when no version is open. */
  areas(): Promise<Area[]>;
  /** The area this chat last ran the job on; undefined for a job the chat has no result of. */
  resultArea(jobId: string): Promise<ResultArea | undefined>;
};

/** The area a result belongs to: the one it was run on or made for, or none any more once that area is deleted. */
export type ResultArea = { gone: false; id: string } | { gone: true };

/** The line shown while the tool runs. `subject` names a run the user may have to wait for, such as "Buildings". */
export type ToolLabel = { text: string; subject?: string };

/**
 * What goes back to the model: anything that can be written as JSON. `offers` are buttons for the answer, which
 * the model never sees. `drawn` is the id of a result the call put on the map, so its answer offers that no more.
 * `createdAreaId` is an area the call created, which a workspace watching the answer opens.
 */
export type ToolResult = { output: unknown; offers?: Offer[]; drawn?: string; createdAreaId?: string };

/**
 * A job for the loop to wait on; `about` says what it holds, such as `buildings on "Centrum"`, and `areaId` is the
 * area it is run on: a job keeps none itself, and two areas can have the same box. `offers` are what
 * its answer lets the user do with the result once the job has completed. `reused` when the call started nothing
 * and the job is an earlier one that asked for the same.
 */
export type StartedJob = { job: Job; about: string; areaId: string; offers?: Offer[]; reused?: boolean };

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
  /** For a tool that keeps something open for a turn's calls: told once the turn has ended, however it ended. */
  turnEnded?(turnId: string): Promise<void>;
};
