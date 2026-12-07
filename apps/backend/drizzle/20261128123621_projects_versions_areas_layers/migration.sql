CREATE TABLE "areas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"version_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"west" double precision NOT NULL,
	"south" double precision NOT NULL,
	"east" double precision NOT NULL,
	"north" double precision NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "layers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"area_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"opacity" double precision DEFAULT 1 NOT NULL,
	"color" varchar(7) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"user_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"project_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "last_project_id" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "last_version_id" uuid;--> statement-breakpoint
CREATE INDEX "areas_version_id_index" ON "areas" ("version_id");--> statement-breakpoint
CREATE INDEX "layers_area_id_index" ON "layers" ("area_id");--> statement-breakpoint
CREATE INDEX "layers_job_id_index" ON "layers" ("job_id");--> statement-breakpoint
CREATE INDEX "projects_user_id_index" ON "projects" ("user_id");--> statement-breakpoint
CREATE INDEX "versions_project_id_index" ON "versions" ("project_id");--> statement-breakpoint
CREATE INDEX "settings_last_project_id_index" ON "settings" ("last_project_id");--> statement-breakpoint
CREATE INDEX "settings_last_version_id_index" ON "settings" ("last_version_id");--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_version_id_versions_id_fkey" FOREIGN KEY ("version_id") REFERENCES "versions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_area_id_areas_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_last_project_id_projects_id_fkey" FOREIGN KEY ("last_project_id") REFERENCES "projects"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_last_version_id_versions_id_fkey" FOREIGN KEY ("last_version_id") REFERENCES "versions"("id") ON DELETE SET NULL;