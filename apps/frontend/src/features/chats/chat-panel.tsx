import type { Chat as ChatRecord, ChatMessage } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { HistoryIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { authQueries } from "@/api/auth";
import { chatMutations, chatQueries } from "@/api/chats";
import { ApiError } from "@/api/client/api-error";
import { FloatingCard } from "@/components/common/floating-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { useOpenVersion, type OpenVersion } from "@/features/workspace/use-open-version";
import { AreaChip } from "./area-chip/area-chip.tsx";
import { Composer } from "./composer/composer.tsx";
import { History } from "./history/history.tsx";
import { MessageList } from "./messages/message-list.tsx";
import { projectDeleted } from "./project-deleted.ts";
import { Suggestions } from "./suggestions/suggestions.tsx";
import { useTurnStream } from "./use-turn-stream.ts";

const workspaceRoute = getRouteApi("/");

/** Lurkie: a chat with the agent about the open project, and the user's earlier chats. */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const me = useQuery(authQueries.me());

  if (!me.data) {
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
      </FloatingCard>
    );
  }
  return <Chats active={me.data.status === "active"} onClose={onClose} />;
}

function Chats({ active, onClose }: { active: boolean; onClose: () => void }) {
  const { chat: linkedId } = workspaceRoute.useSearch();
  const navigate = workspaceRoute.useNavigate();
  const project = useOpenProject();
  const projectId = project.status === "open" ? project.project.id : null;
  const [browsing, setBrowsing] = useState(false);
  // The project this panel's view belongs to. A switch to another one leaves the chat behind in the address, and
  // the panel then shows the new project's chats. A chat opened together with its project is not such a switch.
  const [shownFor, setShownFor] = useState<string | null | undefined>(undefined);
  if (project.status !== "pending" && shownFor !== projectId) {
    setShownFor(projectId);
    if (shownFor !== undefined && linkedId === undefined) setBrowsing(true);
  }

  const linked = useQuery({ ...chatQueries.detail(linkedId ?? ""), enabled: linkedId !== undefined });
  // For an address that names a chat of another project than it opens: a chat is shown only while its project
  // is the open one. One whose project is gone, or that never had one, has no project to open.
  const elsewhere =
    project.status !== "pending" &&
    linked.data !== undefined &&
    linked.data.projectId !== null &&
    linked.data.projectId !== projectId;
  const listing = browsing || elsewhere;
  const chat = elsewhere ? undefined : linked.data;

  /** Shows the chat, or a new one for `null`. A chat of another project opens that project with it. */
  function open(target: ChatRecord | null) {
    setBrowsing(false);
    const moves = target !== null && target.projectId !== null && target.projectId !== projectId;
    void navigate({
      search: (search) => ({
        ...search,
        chat: target?.id,
        ...(moves ? { project: target.projectId ?? undefined, version: undefined, area: undefined } : {}),
      }),
    });
  }

  // Back to the chat that was open, or to a new one when there is none for this project.
  function back() {
    if (elsewhere) open(null);
    else setBrowsing(false);
  }

  return (
    <FloatingCard
      title={listing ? "Chats" : "Lurkie"}
      onClose={onClose}
      {...(listing ? { onBack: back } : {})}
      actions={
        !listing && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Chat history"
              onClick={() => {
                setBrowsing(true);
              }}
            >
              <HistoryIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="New chat"
              onClick={() => {
                open(null);
              }}
            >
              <PlusIcon />
            </Button>
          </>
        )
      }
      className="h-full"
      bodyClassName="flex-1 overflow-hidden p-0"
    >
      {listing ? (
        <History
          projectId={projectId}
          onOpen={open}
          onDeleted={(chatId) => {
            if (chatId === linkedId) void navigate({ search: (search) => ({ ...search, chat: undefined }) });
          }}
        />
      ) : (
        <Chat
          active={active}
          chat={chat}
          loading={project.status === "pending" || (linkedId !== undefined && linked.isPending)}
        />
      )}
    </FloatingCard>
  );
}

type ChatProps = { active: boolean; chat: ChatRecord | undefined; loading: boolean };

function Chat({ active, chat, loading }: ChatProps) {
  const navigate = workspaceRoute.useNavigate();
  const project = useOpenProject();
  const { versionId, area } = useOpenArea();
  const projectId = project.status === "open" ? project.project.id : null;
  const version = useOpenVersion(projectId);
  // A chat that never had a project stays one about the catalogue, whatever is open now.
  const inProject = projectId !== null && chat?.projectId !== null;

  const availability = useQuery(chatQueries.availability());
  const messages = useQuery({ ...chatQueries.messages(chat?.id ?? ""), enabled: chat !== undefined });
  const items = messages.data?.items ?? [];
  const ask = useMutation(chatMutations.ask());

  const answeringTurnId = unansweredTurnId(items);
  const stream = useTurnStream(chat?.id ?? "", answeringTurnId);
  const answering = answeringTurnId !== null || ask.isPending;
  const unavailable = unavailableLine(active, availability.data?.available);
  // Why a suggested question was not sent. One typed into the input says so there.
  const [notSent, setNotSent] = useState<string>();

  async function send(text: string): Promise<void> {
    const where = inProject
      ? { projectId, versionId, areaId: area?.id ?? null }
      : { projectId: null, versionId: null, areaId: null };
    try {
      const { chatId } = await ask.mutateAsync({ chatId: chat?.id ?? null, question: { text, ...where } });
      if (chatId !== chat?.id) await navigate({ search: (search) => ({ ...search, chat: chatId }), replace: true });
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

  // A suggested question and "Try again" are sent as they are, with nowhere of their own to say why not.
  function sendAsItIs(question: string): void {
    setNotSent(undefined);
    send(question).catch((error: unknown) => {
      setNotSent(error instanceof Error ? error.message : "The question could not be sent.");
    });
  }
  const readOnly = chat !== undefined && projectDeleted(chat);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Reversed, so the view stays at the newest text while an answer grows, unless the user has scrolled up. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-3">
        <div className="mb-auto">
          {loading || (chat !== undefined && messages.isPending) ? (
            <Spinner className="mx-auto my-4" />
          ) : items.length === 0 && !ask.isPending ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Ask Lurkie about the open area, or about the Datasets you can run on it.
              </p>
              <Suggestions
                open={!inProject ? "nothing" : area === undefined ? "project" : "area"}
                disabled={unavailable !== undefined}
                onAsk={sendAsItIs}
              />
              {notSent !== undefined && <p className="text-xs text-muted-foreground">{notSent}</p>}
            </div>
          ) : (
            <MessageList
              messages={items}
              sending={
                ask.isPending
                  ? { text: ask.variables.question.text, areaName: area?.name ?? null, inProject }
                  : undefined
              }
              stream={answeringTurnId === null ? undefined : stream}
              onTryAgain={answering || unavailable !== undefined || readOnly ? undefined : sendAsItIs}
            />
          )}
          {items.length > 0 && notSent !== undefined && <p className="mt-2 text-xs text-muted-foreground">{notSent}</p>}
        </div>
      </div>
      {readOnly ? (
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          This chat&apos;s project was deleted. You can still read it and download its files.
        </p>
      ) : (
        <Composer
          unavailable={unavailable}
          answering={answering}
          onSend={send}
          area={inProject && <AreaChip name={areaLabel(area?.name, version)} className="ml-1" />}
        />
      )}
    </div>
  );
}

/** The open area with its version, as the input shows it: "Centrum · Version 2". Null when no area is open. */
function areaLabel(areaName: string | undefined, version: OpenVersion): string | null {
  if (areaName === undefined) return null;
  return version.status === "open" ? `${areaName} · ${version.version.name}` : areaName;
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
