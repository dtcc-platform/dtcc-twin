import { sql } from "drizzle-orm";
import type { PgAsyncDatabase, PgInsertValue, PgQueryResultHKT, PgTable } from "drizzle-orm/pg-core";
import { caseStudies } from "../src/modules/case-studies/case-studies.table.js";
import { items } from "../src/modules/items/items.table.js";
import { firstVersionName } from "../src/modules/projects/default-name.js";
import { areas } from "../src/modules/projects/areas/areas.table.js";
import { projects } from "../src/modules/projects/projects.table.js";
import { versions } from "../src/modules/projects/versions/versions.table.js";
import { settings } from "../src/modules/settings/settings.table.js";
import { hashPassword } from "../src/modules/users/password.js";
import { users } from "../src/modules/users/users.table.js";

/** Every seeded user logs in with this; seeding refuses to run in production. */
export const developmentPassword = "password";
const passwordHash = await hashPassword(developmentPassword);

// Fixed ids so rows below can refer to each other.
const ada = "00000000-0000-7000-8000-000000000001";
const alan = "00000000-0000-7000-8000-000000000002";
const johanneberg = "00000000-0000-7000-8000-000000000003";
const johannebergVersion = "00000000-0000-7000-8000-000000000004";
const lindholmen = "00000000-0000-7000-8000-000000000005";

/** Inserted in order, so a table comes after the tables it references. Also what seeding counts and wipes. */
export const seedData = [
  rows(users, [
    { email: "admin@example.com", name: "Admin", passwordHash, role: "admin", status: "active" },
    { id: ada, email: "ada@example.com", name: "Ada Lovelace", passwordHash, status: "active", tier: "elevated" },
    { id: alan, email: "alan@example.com", name: "Alan Turing", passwordHash, status: "active" },
    { email: "katherine@example.com", name: "Katherine Johnson", passwordHash },
    { email: "charles@example.com", name: "Charles Babbage", passwordHash, status: "disabled" },
  ]),
  // Alan has no row, so he gets the defaults.
  rows(settings, [{ userId: ada, theme: "dark", notificationsEnabled: false }]),
  rows(items, [
    { userId: ada, name: "Analytical Engine notes", description: "Note G: computing Bernoulli numbers." },
    { userId: ada, name: "Punched cards" },
    { userId: alan, name: "Enigma rotor", description: "Spare, from the Bombe." },
  ]),
  // Two case studies, which no user owns: one published, with an area but no layers yet, and a draft.
  rows(projects, [
    { id: johanneberg, kind: "case_study", name: "Johanneberg campus" },
    { id: lindholmen, kind: "case_study", name: "Lindholmen" },
  ]),
  rows(versions, [
    { id: johannebergVersion, projectId: johanneberg, name: firstVersionName },
    { projectId: lindholmen, name: firstVersionName },
  ]),
  rows(areas, [
    { versionId: johannebergVersion, name: "Campus", west: 11.968, south: 57.685, east: 11.982, north: 57.693 },
  ]),
  rows(caseStudies, [
    {
      projectId: johanneberg,
      tag: "Air Quality",
      description: "How traffic on the surrounding streets changes the air across the campus.",
      studyDate: "2026-05-20",
      publishedAt: sql`now()`,
    },
    { projectId: lindholmen },
  ]),
];

// Types each row against its own table, so a renamed or missing column fails the typecheck.
function rows<T extends PgTable>(table: T, values: PgInsertValue<T>[]) {
  return { table, values, insert: (db: PgAsyncDatabase<PgQueryResultHKT>) => db.insert(table).values(values) };
}
