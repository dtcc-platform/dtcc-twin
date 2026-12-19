import type { CaseStudy, Project, User } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { openProjectFrom } from "./open-project.ts";

const mine: Project = {
  id: "p1",
  name: "Mine",
  createdAt: "2026-11-22T10:00:00.000Z",
  updatedAt: "2026-11-22T10:00:00.000Z",
};
const study: CaseStudy = {
  id: "s1",
  name: "Lindholmen air quality",
  tag: null,
  description: null,
  studyDate: null,
  publishedAt: "2026-11-22T10:00:00.000Z",
};

function user(role: User["role"]): User {
  return {
    id: "u1",
    email: "ada@example.com",
    name: "Ada",
    role,
    status: "active",
    tier: "default",
    createdAt: "2026-11-22T10:00:00.000Z",
    updatedAt: "2026-11-22T10:00:00.000Z",
  };
}

const loaded = { projects: [mine], caseStudies: [study], failed: false };

describe("openProjectFrom", () => {
  it("waits for who is logged in, as a reader who may edit, so a user's add buttons don't blink", () => {
    expect(openProjectFrom({ ...loaded, me: undefined, linkedId: mine.id })).toEqual({
      status: "pending",
      scope: "personal",
      canEdit: true,
    });
  });

  it("opens a user's own project, theirs to edit, without waiting for the case studies", () => {
    expect(openProjectFrom({ ...loaded, me: user("user"), caseStudies: undefined, linkedId: mine.id })).toEqual({
      status: "open",
      project: mine,
      scope: "personal",
      canEdit: true,
    });
    expect(openProjectFrom({ ...loaded, me: user("user"), caseStudies: undefined, linkedId: undefined })).toMatchObject(
      { status: "open", project: mine },
    );
  });

  it("opens a case study for a user or nobody to view, and for an admin to edit", () => {
    const viewing = { status: "open", project: study, scope: "case-study", canEdit: false };
    expect(openProjectFrom({ ...loaded, me: user("user"), linkedId: study.id })).toEqual(viewing);
    expect(openProjectFrom({ ...loaded, me: null, projects: [], linkedId: study.id })).toEqual(viewing);
    expect(openProjectFrom({ ...loaded, me: user("admin"), linkedId: study.id })).toEqual({
      status: "open",
      project: study,
      scope: "case-study-admin",
      canEdit: true,
    });
  });

  it("waits for the case studies when the address names something that isn't the user's own", () => {
    const waiting = { ...loaded, caseStudies: undefined, linkedId: study.id };
    expect(openProjectFrom({ ...waiting, me: user("user") }).status).toBe("pending");
    expect(openProjectFrom({ ...waiting, me: null, projects: [] }).status).toBe("pending");
  });

  it("waits for a user's projects", () => {
    expect(openProjectFrom({ ...loaded, me: user("user"), projects: undefined, linkedId: undefined }).status).toBe(
      "pending",
    );
  });

  it("says a user has none, and that nobody is logged in, when nothing opens; nobody can never edit", () => {
    expect(openProjectFrom({ ...loaded, me: user("user"), projects: [], linkedId: undefined })).toEqual({
      status: "none",
      scope: "personal",
      canEdit: true,
    });
    expect(openProjectFrom({ ...loaded, me: null, projects: [], linkedId: undefined })).toEqual({
      status: "logged-out",
      scope: "personal",
      canEdit: false,
    });
    expect(openProjectFrom({ ...loaded, me: null, projects: [], linkedId: "gone" }).status).toBe("logged-out");
  });

  it("opens a user's own project when the case studies can't be loaded, and is unavailable without the projects", () => {
    const broken = { me: user("user"), caseStudies: undefined, failed: true };
    expect(openProjectFrom({ ...broken, projects: [mine], linkedId: study.id })).toMatchObject({
      status: "open",
      project: mine,
    });
    expect(openProjectFrom({ ...broken, projects: undefined, linkedId: undefined }).status).toBe("unavailable");
  });
});
