import { describe, expect, it } from "vitest";
import {
  chatListQuerySchema,
  chatMessageListSchema,
  chatMessageSchema,
  chatSchema,
  chatStreamEventSchema,
  chatTurnSchema,
  createChatBodySchema,
  maxChatTitleLength,
  maxQuestionLength,
  offerSchema,
  sendQuestionBodySchema,
  updateChatBodySchema,
} from "./chats.js";

const id = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";
const now = "2026-12-12T10:00:00.000Z";
const nowhere = { projectId: null, versionId: null, areaId: null };

describe("chatSchema", () => {
  it("strips properties the API does not declare", () => {
    const chat = { id, userId: id, projectId: null, projectName: null, title: null, createdAt: now, updatedAt: now };

    expect(chatSchema.parse({ ...chat, internalNote: "secret" })).toEqual(chat);
  });
});

describe("createChatBodySchema", () => {
  it("names the project, or null for a chat without one", () => {
    expect(createChatBodySchema.parse({ projectId: null })).toEqual({ projectId: null });
    expect(createChatBodySchema.safeParse({}).success).toBe(false);
  });

  it("takes no owner and no title", () => {
    expect(createChatBodySchema.safeParse({ projectId: null, userId: id }).success).toBe(false);
    expect(createChatBodySchema.safeParse({ projectId: null, title: "Mine" }).success).toBe(false);
  });
});

describe("chatListQuerySchema", () => {
  it("lists the latest twenty of all chats unless told otherwise", () => {
    expect(chatListQuerySchema.parse({})).toEqual({ limit: 20, offset: 0 });
  });

  it("takes a project to list the chats of, which must be a UUID", () => {
    expect(chatListQuerySchema.parse({ projectId: id }).projectId).toBe(id);
    expect(chatListQuerySchema.safeParse({ projectId: "mine" }).success).toBe(false);
  });
});

describe("updateChatBodySchema", () => {
  it("trims the title, and takes none that is empty or too long", () => {
    expect(updateChatBodySchema.parse({ title: "  Tall buildings  " })).toEqual({ title: "Tall buildings" });
    expect(updateChatBodySchema.safeParse({ title: "   " }).success).toBe(false);
    expect(updateChatBodySchema.safeParse({ title: "a".repeat(maxChatTitleLength + 1) }).success).toBe(false);
  });

  it("changes the title and nothing else", () => {
    expect(updateChatBodySchema.safeParse({}).success).toBe(false);
    expect(updateChatBodySchema.safeParse({ title: "Mine", projectId: null }).success).toBe(false);
  });
});

describe("sendQuestionBodySchema", () => {
  it("trims the question", () => {
    expect(sendQuestionBodySchema.parse({ text: "  How many buildings?  ", ...nowhere }).text).toBe(
      "How many buildings?",
    );
  });

  it("rejects a blank question and one above the limit", () => {
    expect(sendQuestionBodySchema.safeParse({ text: "   ", ...nowhere }).success).toBe(false);
    expect(sendQuestionBodySchema.safeParse({ text: "x".repeat(maxQuestionLength), ...nowhere }).success).toBe(true);
    expect(sendQuestionBodySchema.safeParse({ text: "x".repeat(maxQuestionLength + 1), ...nowhere }).success).toBe(
      false,
    );
  });

  it("rejects unknown keys", () => {
    expect(sendQuestionBodySchema.safeParse({ text: "Hi", ...nowhere, chatId: id }).success).toBe(false);
  });
});

describe("chatMessageSchema", () => {
  it("tells a question from an answer by its kind", () => {
    const context = { ...nowhere, projectName: null, versionName: null, areaName: null };
    const question = { kind: "question", id, chatId: id, turnId: id, text: "Hi", context, createdAt: now };
    const answer = {
      kind: "answer",
      id,
      chatId: id,
      turnId: id,
      text: "Hello",
      ending: "finished",
      offers: [{ kind: "download-package", jobId: id, title: "Buildings on Centrum" }],
      createdAt: now,
    };

    expect(chatMessageSchema.parse(question)).toEqual(question);
    expect(chatMessageSchema.parse(answer)).toEqual(answer);
    expect(chatMessageSchema.safeParse({ ...answer, ending: "stopped" }).success).toBe(false);
  });
});

describe("offerSchema", () => {
  const title = "Buildings on Centrum";

  it("takes the three things an answer can offer, and nothing else", () => {
    const onMap = { kind: "show-on-map", jobId: id, areaId: id, layerName: "Buildings", title };
    const file = { kind: "download-artifact", jobId: id, format: "geojson", title };

    expect(offerSchema.parse(onMap)).toEqual(onMap);
    expect(offerSchema.parse({ kind: "download-package", jobId: id, title })).toEqual({
      kind: "download-package",
      jobId: id,
      title,
    });
    expect(offerSchema.parse(file)).toEqual(file);
    expect(offerSchema.safeParse({ kind: "remove-layer", jobId: id, title }).success).toBe(false);
  });

  it("needs the area a result is shown on", () => {
    expect(offerSchema.safeParse({ kind: "show-on-map", jobId: id, layerName: "Buildings", title }).success).toBe(
      false,
    );
  });
});

describe("chatMessageListSchema", () => {
  it("strips what a stored message has beyond a question or an answer", () => {
    const answer = {
      kind: "answer",
      id,
      chatId: id,
      turnId: id,
      text: "Hello",
      ending: "finished",
      offers: [],
      createdAt: now,
    };

    expect(chatMessageListSchema.parse({ items: [{ ...answer, context: null, modelRequests: [] }] })).toEqual({
      items: [answer],
    });
  });
});

describe("chatTurnSchema", () => {
  it("has no stopped state: an answer cannot be stopped", () => {
    const turn = { id, chatId: id, state: "queued", createdAt: now, updatedAt: now };

    expect(chatTurnSchema.parse(turn)).toEqual(turn);
    expect(chatTurnSchema.safeParse({ ...turn, state: "stopped" }).success).toBe(false);
  });
});

describe("chatStreamEventSchema", () => {
  it("accepts each kind of event", () => {
    const events = [
      { type: "text", text: "There are " },
      {
        type: "tool-started",
        id: "call-1",
        label: "Running Buildings on Centrum",
        subject: "Buildings",
        startedAt: "2026-12-12T10:00:00.000Z",
      },
      {
        type: "tool-started",
        id: "call-2",
        label: "Looking up Buildings",
        subject: null,
        startedAt: "2026-12-12T10:00:00.000Z",
      },
      { type: "tool-finished", id: "call-1" },
      { type: "tool-finished", id: "call-2", createdAreaId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81" },
      { type: "finished", outcome: "done" },
      { type: "finished", outcome: "failed" },
      { type: "start-over" },
    ];

    for (const event of events) expect(chatStreamEventSchema.parse(event)).toEqual(event);
  });

  it("rejects an unknown kind and a stopped ending", () => {
    expect(chatStreamEventSchema.safeParse({ type: "heartbeat" }).success).toBe(false);
    expect(chatStreamEventSchema.safeParse({ type: "finished", outcome: "stopped" }).success).toBe(false);
  });
});
