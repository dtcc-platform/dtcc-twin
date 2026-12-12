import type { ChatMessage } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { authQueries } from "@/api/auth";
import { chatMutations, chatQueries } from "@/api/chats";
import { ApiError } from "@/api/client/api-error";
import { FloatingCard } from "@/components/common/floating-card";
import { buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { Composer } from "./composer/composer.tsx";
import { MessageList } from "./messages/message-list.tsx";
import { useTurnStream } from "./use-turn-stream.ts";

const workspaceRoute = getRouteApi("/");

/** Lurkie: a chat with the agent about the open project. */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const me = useQuery(authQueries.me());

  return (
    <FloatingCard title="Lurkie" onClose={onClose} className="h-full" bodyClassName="flex-1 overflow-hidden p-0">
      {me.isPending && <Spinner className="mx-auto my-4" />}
      {me.data === null && (
        <div className="flex flex-col items-start gap-3 p-4 text-sm">
          <p className="text-muted-foreground">Log in to ask Lurkie about your areas.</p>
          <Link to="/" search={{ auth: "login" }} className={buttonVariants({ size: "sm" })}>
            Log in
          </Link>
        </div>
      )}
      {me.data && <Chat active={me.data.status === "active"} />}
    </FloatingCard>
  );
}

function Chat({ active }: { active: boolean }) {
  const { chat: linkedId } = workspaceRoute.useSearch();
  const navigate = workspaceRoute.useNavigate();
  const project = useOpenProject();
  const { versionId, area } = useOpenArea();
  const projectId = project.status === "open" ? project.project.id : null;

  const availability = useQuery(chatQueries.availability());
  const linked = useQuery({ ...chatQueries.detail(linkedId ?? ""), enabled: linkedId !== undefined });
  // A chat belongs to one project: the address's chat is shown only while that project is the open one.
  const chat = linked.data?.projectId === projectId ? linked.data : undefined;
  const messages = useQuery({ ...chatQueries.messages(chat?.id ?? ""), enabled: chat !== undefined });
  const items = messages.data?.items ?? [];
  const ask = useMutation(chatMutations.ask());

  const answeringTurnId = unansweredTurnId(items);
  const stream = useTurnStream(chat?.id ?? "", answeringTurnId);
  const answering = answeringTurnId !== null || ask.isPending;

  async function send(text: string): Promise<void> {
    try {
      const { chatId } = await ask.mutateAsync({
        chatId: chat?.id ?? null,
        question: { text, projectId, versionId, areaId: area?.id ?? null },
      });
      if (chatId !== linkedId) await navigate({ search: (search) => ({ ...search, chat: chatId }), replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // Another tab got there first: its question and the answer being written show here too.
        void messages.refetch();
        throw new Error("Lurkie is still answering in this chat.", { cause: error });
      }
      if (error instanceof ApiError && error.status === 503) void availability.refetch();
      throw error;
    }
  }

  const loading =
    project.status === "pending" ||
    (linkedId !== undefined && linked.isPending) ||
    (chat !== undefined && messages.isPending);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Reversed, so the view stays at the newest text while an answer grows, unless the user has scrolled up. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-3">
        <div className="mb-auto">
          {loading ? (
            <Spinner className="mx-auto my-4" />
          ) : items.length === 0 && !ask.isPending ? (
            <p className="text-sm text-muted-foreground">
              Ask Lurkie about the open area, or about the Datasets you can run on it.
            </p>
          ) : (
            <MessageList
              messages={items}
              sending={ask.isPending ? ask.variables.question.text : undefined}
              stream={answeringTurnId === null ? undefined : stream}
            />
          )}
        </div>
      </div>
      <Composer
        unavailable={unavailableLine(active, availability.data?.available)}
        answering={answering}
        onSend={send}
      />
    </div>
  );
}

/** The turn still being answered: a chat's last question has no answer until its turn has ended. */
function unansweredTurnId(messages: ChatMessage[]): string | null {
  const last = messages.at(-1);
  return last?.kind === "question" ? last.turnId : null;
}

function unavailableLine(active: boolean, available: boolean | undefined): string | undefined {
  if (!active) return "Your account is not active yet.";
  if (available === false) return "Lurkie is not available right now.";
  // Until the answer is in, the input is off without a reason to give.
  return available === undefined ? "" : undefined;
}
