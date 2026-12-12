import { defineRelations } from "drizzle-orm";
import { sessions } from "../../modules/auth/sessions.table.js";
import { caseStudies } from "../../modules/case-studies/case-studies.table.js";
import { items } from "../../modules/items/items.table.js";
import { jobs } from "../../modules/jobs/jobs.table.js";
import { apiKeys } from "../../modules/keys/keys.table.js";
import { areas } from "../../modules/projects/areas/areas.table.js";
import { layers } from "../../modules/projects/layers/layers.table.js";
import { projects } from "../../modules/projects/projects.table.js";
import { versions } from "../../modules/projects/versions/versions.table.js";
import { savedAreas } from "../../modules/saved-areas/saved-areas.table.js";
import { settings } from "../../modules/settings/settings.table.js";
import { users } from "../../modules/users/users.table.js";

// Add every new table here, even one without relations, or `db.query.<table>` won't exist.
export const relations = defineRelations(
  { users, settings, items, sessions, jobs, apiKeys, savedAreas, projects, versions, areas, layers, caseStudies },
  (r) => ({
    users: {
      settings: r.one.settings({ from: r.users.id, to: r.settings.userId }),
      items: r.many.items(),
      sessions: r.many.sessions(),
      jobs: r.many.jobs(),
      apiKeys: r.many.apiKeys(),
      savedAreas: r.many.savedAreas(),
      projects: r.many.projects(),
    },
    settings: {
      user: r.one.users({ from: r.settings.userId, to: r.users.id, optional: false }),
    },
    items: {
      user: r.one.users({ from: r.items.userId, to: r.users.id, optional: false }),
    },
    sessions: {
      user: r.one.users({ from: r.sessions.userId, to: r.users.id, optional: false }),
    },
    jobs: {
      user: r.one.users({ from: r.jobs.userId, to: r.users.id, optional: false }),
      layers: r.many.layers(),
    },
    apiKeys: {
      user: r.one.users({ from: r.apiKeys.userId, to: r.users.id, optional: false }),
    },
    savedAreas: {
      user: r.one.users({ from: r.savedAreas.userId, to: r.users.id, optional: false }),
    },
    projects: {
      user: r.one.users({ from: r.projects.userId, to: r.users.id }),
      versions: r.many.versions(),
      caseStudy: r.one.caseStudies({ from: r.projects.id, to: r.caseStudies.projectId }),
    },
    versions: {
      project: r.one.projects({ from: r.versions.projectId, to: r.projects.id, optional: false }),
      areas: r.many.areas(),
    },
    areas: {
      version: r.one.versions({ from: r.areas.versionId, to: r.versions.id, optional: false }),
      layers: r.many.layers(),
    },
    caseStudies: {
      project: r.one.projects({ from: r.caseStudies.projectId, to: r.projects.id, optional: false }),
    },
    layers: {
      area: r.one.areas({ from: r.layers.areaId, to: r.areas.id, optional: false }),
      job: r.one.jobs({ from: r.layers.jobId, to: r.jobs.id, optional: false }),
    },
  }),
);
