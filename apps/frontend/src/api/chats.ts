import {
  chatStreamEventSchema,
  type Chat,
  type ChatAvailability,
  type ChatMessageList,
  type ChatPage,
  type ChatTurn,
  type SendQuestionBody,
  type UpdateChatBody,
} from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { openEventStream } from "./client/event-stream.ts";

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
  /** A chat's questions and answers, oldest first. A last question with no answer is still being answered. */
  messages: (chatId: string) =>
    queryOptions({
      queryKey: [...all, "messages", chatId],
      queryFn: async ({ signal }) => (await api.get<ChatMessageList>(`/chats/${chatId}/messages`, { signal })).data,
    }),
};

export const chatMutations = {
  /** Sends a question, starting a chat in the question's project first when there is none to send it in. */
  ask: () =>
    mutationOptions({
      mutationFn: async ({ chatId, question }: { chatId: string | null; question: SendQuestionBody }) => {
        const id = chatId ?? (await api.post<Chat>("/chats", { projectId: question.projectId })).data.id;
        const turn = (await api.post<ChatTurn>(`/chats/${id}/questions`, question)).data;
        return { chatId: id, turn };
      },
      // Awaited, and with the chat's own queries loaded: the question then shows without a gap once this settles.
      onSuccess: async ({ chatId }, _variables, _onMutateResult, { client }) => {
        await client.invalidateQueries({ queryKey: all });
        await Promise.all([
          client.query({ ...chatQueries.detail(chatId), staleTime: "static" }),
          client.query({ ...chatQueries.messages(chatId), staleTime: "static" }),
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
  /** A turn's answer as events: all of it so far, then what follows, until the turn has finished. */
  turn: (turnId: string, signal: AbortSignal) =>
    openEventStream(api, `/chats/turns/${turnId}/stream`, chatStreamEventSchema, signal),
};
