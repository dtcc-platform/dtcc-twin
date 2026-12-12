import { beforeEach, describe, expect, it } from "vitest";
import { query, truncateAllTables } from "../helpers/database.js";

describe("Case study tables (e2e)", () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAllTables();
    const [user] = await query<{ id: string }>(
      "insert into users (email, name, password_hash) values ('ada@example.com', 'Ada', 'hash') returning id",
    );
    if (!user) throw new Error("INSERT … RETURNING returned no row");
    userId = user.id;
  });

  it("gives every project an owner, except a case study, which has none", async () => {
    await query("insert into projects (name, user_id) values ('Mine', $1)", [userId]);
    await query("insert into projects (name, kind) values ('Lindholmen', 'case_study')");

    await expect(query("insert into projects (name) values ('Nobody''s')")).rejects.toThrow(/projects_owner_check/);
    await expect(
      query("insert into projects (name, kind, user_id) values ('Ada''s study', 'case_study', $1)", [userId]),
    ).rejects.toThrow(/projects_owner_check/);
  });

  it("keeps a case study when a user is deleted, and deletes its card with the case study", async () => {
    await query("insert into projects (name, user_id) values ('Mine', $1)", [userId]);
    const [caseStudy] = await query<{ id: string }>(
      "insert into projects (name, kind) values ('Lindholmen', 'case_study') returning id",
    );
    if (!caseStudy) throw new Error("INSERT … RETURNING returned no row");
    await query("insert into case_studies (project_id, tag) values ($1, 'Air Quality')", [caseStudy.id]);

    await query("delete from users where id = $1", [userId]);
    expect(await query("select name from projects")).toEqual([{ name: "Lindholmen" }]);
    expect(await query("select tag, published_at from case_studies")).toEqual([
      { tag: "Air Quality", published_at: null },
    ]);

    await query("delete from projects where id = $1", [caseStudy.id]);
    expect(await query("select project_id from case_studies")).toEqual([]);
  });
});
