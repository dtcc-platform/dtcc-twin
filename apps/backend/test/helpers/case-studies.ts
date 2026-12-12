import { query } from "./database.js";

/** A draft case study put straight into the database, with the "Version 1" every project starts with. */
export async function insertCaseStudy(name = "Lindholmen air quality"): Promise<{ id: string; versionId: string }> {
  const [project] = await query<{ id: string }>(
    "insert into projects (name, kind) values ($1, 'case_study') returning id",
    [name],
  );
  if (!project) throw new Error("INSERT … RETURNING returned no row");
  const [version] = await query<{ id: string }>(
    "insert into versions (project_id, name) values ($1, 'Version 1') returning id",
    [project.id],
  );
  if (!version) throw new Error("INSERT … RETURNING returned no row");
  await query("insert into case_studies (project_id) values ($1)", [project.id]);
  return { id: project.id, versionId: version.id };
}
