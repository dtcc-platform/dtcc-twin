CREATE TABLE "agent_results" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"user_id" uuid NOT NULL,
	"chat_id" uuid,
	"made_from_id" uuid NOT NULL,
	"area_id" uuid,
	"title" varchar(100) NOT NULL,
	"format" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_steps" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"turn_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_tool_calls" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"step_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"call_id" text NOT NULL,
	"name" text NOT NULL,
	"input" jsonb,
	"output" text NOT NULL,
	"is_error" boolean NOT NULL,
	"job_id" uuid,
	"area_id" uuid,
	"job_about" text,
	"offers" jsonb,
	"drawn_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_turns" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"chat_id" uuid NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"model_requests" jsonb DEFAULT '[]' NOT NULL,
	"started_jobs" jsonb DEFAULT '[]' NOT NULL,
	"question" text NOT NULL,
	"context" jsonb NOT NULL,
	"answer" text,
	"offers" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_turns_answer_when_ended_check" CHECK (("answer" is not null) = ("state" in ('done', 'failed')))
);
--> statement-breakpoint
CREATE TABLE "chats" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"project_name" varchar(100),
	"title" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "layers" ADD COLUMN "agent_result_id" uuid;--> statement-breakpoint
ALTER TABLE "layers" ALTER COLUMN "job_id" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "agent_results_user_id_index" ON "agent_results" ("user_id");--> statement-breakpoint
CREATE INDEX "agent_results_chat_id_index" ON "agent_results" ("chat_id");--> statement-breakpoint
CREATE INDEX "agent_results_area_id_index" ON "agent_results" ("area_id");--> statement-breakpoint
CREATE INDEX "chat_steps_turn_id_index" ON "chat_steps" ("turn_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_tool_calls_step_id_position_unique" ON "chat_tool_calls" ("step_id","position");--> statement-breakpoint
CREATE INDEX "chat_tool_calls_job_id_index" ON "chat_tool_calls" ("job_id");--> statement-breakpoint
CREATE INDEX "chat_tool_calls_area_id_index" ON "chat_tool_calls" ("area_id");--> statement-breakpoint
CREATE INDEX "chat_turns_chat_id_index" ON "chat_turns" ("chat_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_turns_one_unfinished_per_chat_index" ON "chat_turns" ("chat_id") WHERE "state" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "chats_user_id_index" ON "chats" ("user_id");--> statement-breakpoint
CREATE INDEX "chats_project_id_index" ON "chats" ("project_id");--> statement-breakpoint
CREATE INDEX "layers_agent_result_id_index" ON "layers" ("agent_result_id");--> statement-breakpoint
ALTER TABLE "agent_results" ADD CONSTRAINT "agent_results_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_results" ADD CONSTRAINT "agent_results_chat_id_chats_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "agent_results" ADD CONSTRAINT "agent_results_area_id_areas_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "chat_steps" ADD CONSTRAINT "chat_steps_turn_id_chat_turns_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "chat_turns"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "chat_tool_calls" ADD CONSTRAINT "chat_tool_calls_step_id_chat_steps_id_fkey" FOREIGN KEY ("step_id") REFERENCES "chat_steps"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "chat_tool_calls" ADD CONSTRAINT "chat_tool_calls_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "chat_tool_calls" ADD CONSTRAINT "chat_tool_calls_area_id_areas_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "chat_turns" ADD CONSTRAINT "chat_turns_chat_id_chats_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_agent_result_id_agent_results_id_fkey" FOREIGN KEY ("agent_result_id") REFERENCES "agent_results"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_one_result_check" CHECK (num_nonnulls("job_id", "agent_result_id") = 1);