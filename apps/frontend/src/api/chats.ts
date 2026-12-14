import {
  chatStreamEventSchema,
  type Chat,
  type ChatAvailability,
  type ChatPage,
  type ChatStreamEvent,
  type ChatTurn,
  type ChatTurnList,
  type SendQuestionBody,
  type UpdateChatBody,
} from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { followEventStream, type EventStreamHandlers } from "./client/event-stream.ts";

const all = ["chats"] as const;

export const chatQueries = {
  all,
  /** Whether the agent can be used at all, so the input can say so before a question is sent. */
  availability: () =>
    queryOptions({
      queryKey: [...all, "availability"],
      queryFn: async ({ signal }) => (await api.get<ChatAvailability>("/chats/availability", { signal })).data,
    }),
  /** The user's latest chats, the one asked in last first; with a project, only that project's. */
  list: (query: { projectId?: string } = {}) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<ChatPage>("/chats", { params: query, signal })).data,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: [...all, "detail", id],
      queryFn: async ({ signal }) => (await api.get<Chat>(`/chats/${id}`, { signal })).data,
    }),
  /** A chat's turns, oldest first: each question with its answer. A last turn that has not ended has none yet. */
  turns: (chatId: string) =>
    queryOptions({
      queryKey: [...all, "turns", chatId],
      queryFn: async ({ signal }) => (await api.get<ChatTurnList>(`/chats/${chatId}/turns`, { signal })).data,
    }),
};

export const chatMutations = {
  /** Sends a question to the chat, or starts a chat in the question's project with it for `null`. */
  ask: () =>
    mutationOptions({
      mutationFn: async ({ chatId, question }: { chatId: string | null; question: SendQuestionBody }) =>
        (await api.post<ChatTurn>(chatId === null ? "/chats" : `/chats/${chatId}/questions`, question)).data,
      // Awaited, and with the chat's own queries loaded: the question then shows without a gap once this settles.
      onSuccess: async ({ chatId }, _variables, _onMutateResult, { client }) => {
        await client.invalidateQueries({ queryKey: all });
        await Promise.all([
          client.query({ ...chatQueries.detail(chatId), staleTime: "static" }),
          client.query({ ...chatQueries.turns(chatId), staleTime: "static" }),
        ]);
      },
    }),
  rename: () =>
    mutationOptions({
      mutationFn: async ({ id, ...body }: UpdateChatBody & { id: string }) =>
        (await api.patch<Chat>(`/chats/${id}`, body)).data,
      onSuccess: (_chat, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/chats/${id}`);
      },
      onSuccess: (_result, _id, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
};

export const chatStreams = {
  /** A turn's answer as events until the turn has finished: every connection gets all of it so far, then what follows. */
  turn: (turnId: string, handlers: EventStreamHandlers<ChatStreamEvent>, signal: AbortSignal) =>
    followEventStream(
      api,
      {
        url: `/chats/turns/${turnId}/stream`,
        schema: chatStreamEventSchema,
        isLast: (event) => event.type === "finished",
      },
      handlers,
      signal,
    ),
};
