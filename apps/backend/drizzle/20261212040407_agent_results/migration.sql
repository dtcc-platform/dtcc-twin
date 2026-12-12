CREATE TABLE "agent_results" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"made_from_id" uuid NOT NULL,
	"area_id" uuid,
	"title" varchar(100) NOT NULL,
	"format" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "layers" ADD COLUMN "agent_result_id" uuid;--> statement-breakpoint
ALTER TABLE "layers" ALTER COLUMN "job_id" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "agent_results_user_id_index" ON "agent_results" ("user_id");--> statement-breakpoint
CREATE INDEX "agent_results_chat_id_index" ON "agent_results" ("chat_id");--> statement-breakpoint
CREATE INDEX "agent_results_area_id_index" ON "agent_results" ("area_id");--> statement-breakpoint
CREATE INDEX "layers_agent_result_id_index" ON "layers" ("agent_result_id");--> statement-breakpoint
ALTER TABLE "agent_results" ADD CONSTRAINT "agent_results_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_results" ADD CONSTRAINT "agent_results_area_id_areas_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_agent_result_id_agent_results_id_fkey" FOREIGN KEY ("agent_result_id") REFERENCES "agent_results"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_one_result_check" CHECK (num_nonnulls("job_id", "agent_result_id") = 1);