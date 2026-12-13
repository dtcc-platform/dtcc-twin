import { defineRelations } from "drizzle-orm";
import { agentResults } from "../../modules/agent-results/agent-results.table.js";
import { sessions } from "../../modules/auth/sessions.table.js";
import { chatMessages } from "../../modules/chats/chat-messages.table.js";
import { chatSteps } from "../../modules/chats/chat-steps.table.js";
import { chatToolCalls } from "../../modules/chats/chat-tool-calls.table.js";
import { chatTurns } from "../../modules/chats/chat-turns.table.js";
import { chats } from "../../modules/chats/chats.table.js";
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
  {
    users,
    settings,
    items,
    sessions,
    jobs,
    agentResults,
    apiKeys,
    savedAreas,
    projects,
    versions,
    areas,
    layers,
    chats,
    chatTurns,
    chatMessages,
    chatSteps,
    chatToolCalls,
  },
  (r) => ({
    users: {
      settings: r.one.settings({ from: r.users.id, to: r.settings.userId }),
      items: r.many.items(),
      sessions: r.many.sessions(),
      jobs: r.many.jobs(),
      agentResults: r.many.agentResults(),
      apiKeys: r.many.apiKeys(),
      savedAreas: r.many.savedAreas(),
      projects: r.many.projects(),
      chats: r.many.chats(),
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
    agentResults: {
      user: r.one.users({ from: r.agentResults.userId, to: r.users.id, optional: false }),
      area: r.one.areas({ from: r.agentResults.areaId, to: r.areas.id }),
      layers: r.many.layers(),
    },
    apiKeys: {
      user: r.one.users({ from: r.apiKeys.userId, to: r.users.id, optional: false }),
    },
    savedAreas: {
      user: r.one.users({ from: r.savedAreas.userId, to: r.users.id, optional: false }),
    },
    projects: {
      user: r.one.users({ from: r.projects.userId, to: r.users.id, optional: false }),
      versions: r.many.versions(),
    },
    versions: {
      project: r.one.projects({ from: r.versions.projectId, to: r.projects.id, optional: false }),
      areas: r.many.areas(),
    },
    areas: {
      version: r.one.versions({ from: r.areas.versionId, to: r.versions.id, optional: false }),
      layers: r.many.layers(),
    },
    layers: {
      area: r.one.areas({ from: r.layers.areaId, to: r.areas.id, optional: false }),
      job: r.one.jobs({ from: r.layers.jobId, to: r.jobs.id }),
      agentResult: r.one.agentResults({ from: r.layers.agentResultId, to: r.agentResults.id }),
    },
    chats: {
      user: r.one.users({ from: r.chats.userId, to: r.users.id, optional: false }),
      project: r.one.projects({ from: r.chats.projectId, to: r.projects.id }),
      turns: r.many.chatTurns(),
      messages: r.many.chatMessages(),
    },
    chatTurns: {
      chat: r.one.chats({ from: r.chatTurns.chatId, to: r.chats.id, optional: false }),
      messages: r.many.chatMessages(),
      steps: r.many.chatSteps(),
    },
    chatMessages: {
      chat: r.one.chats({ from: r.chatMessages.chatId, to: r.chats.id, optional: false }),
      turn: r.one.chatTurns({ from: r.chatMessages.turnId, to: r.chatTurns.id, optional: false }),
    },
    chatSteps: {
      turn: r.one.chatTurns({ from: r.chatSteps.turnId, to: r.chatTurns.id, optional: false }),
      toolCalls: r.many.chatToolCalls(),
    },
    chatToolCalls: {
      step: r.one.chatSteps({ from: r.chatToolCalls.stepId, to: r.chatSteps.id, optional: false }),
      job: r.one.jobs({ from: r.chatToolCalls.jobId, to: r.jobs.id }),
      area: r.one.areas({ from: r.chatToolCalls.areaId, to: r.areas.id }),
    },
  }),
);
