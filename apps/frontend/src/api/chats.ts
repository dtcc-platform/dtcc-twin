import {
  chatEventSchema,
  errorResponseSchema,
  type ChatEvent,
  type CreateChatMessageBody,
  type Chat,
  type ChatHistory,
  type ChatPage,
  type UpdateChatBody,
} from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client";
import { parseEventStream } from "./client/event-stream";

const all = ["chats"] as const;
export const chatQueries = {
  all,
  list: (query: { limit: number }) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<ChatPage>("/chats", { params: query, signal })).data,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: [...all, "detail", id],
      queryFn: async ({ signal }) => (await api.get<ChatHistory>(`/chats/${id}`, { signal })).data,
      refetchInterval: (current) =>
        current.state.data?.answering || (current.state.data?.waitingJobs ?? 0) > 0 ? 3000 : false,
    }),
};
export const chatMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async () => (await api.post<Chat>("/chats")).data,
      onSuccess: (_data, _body, _context, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  rename: () =>
    mutationOptions({
      mutationFn: async ({ id, ...body }: UpdateChatBody & { id: string }) =>
        (await api.patch<Chat>(`/chats/${id}`, body)).data,
      onSuccess: (_data, _body, _context, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/chats/${id}`);
      },
      onSuccess: (_data, _body, _context, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
};
export async function askQuestion(
  chatId: string,
  body: CreateChatMessageBody,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  await api.get<ChatHistory>(`/chats/${chatId}`, { signal });
  const response = await fetch(`${api.defaults.baseURL ?? "/api"}/chats/${chatId}/messages`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    // A proxy in front of the API can answer with an HTML page instead of an error body.
    const error = errorResponseSchema.safeParse(await response.json().catch(() => null));
    const event: ChatEvent = {
      type: "error",
      message: error.success ? error.data.error.message : "The question could not be sent.",
    };
    onEvent(event);
    throw new Error(event.message);
  }
  if (!response.body) throw new Error("The response has no event stream.");
  for await (const event of parseEventStream(decode(response.body), chatEventSchema)) onEvent(event);
}
async function* decode(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        const tail = decoder.decode();
        if (tail) yield tail;
        break;
      }
      yield decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
