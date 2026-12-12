import type { Chat } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { chatQueries } from "@/api/chats";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatRelativeTime } from "@/lib/relative-time";
import { projectDeleted } from "../project-deleted.ts";
import { ChatMenu } from "./chat-menu/chat-menu.tsx";

type HistoryProps = {
  /** The open project, whose chats come first; null when none is open, and all chats are listed. */
  projectId: string | null;
  onOpen: (chat: Chat) => void;
  onDeleted: (chatId: string) => void;
};

/** The user's earlier chats, the one asked in last first: the open project's, or all of them. */
export function History({ projectId, onOpen, onDeleted }: HistoryProps) {
  const [scope, setScope] = useState<"project" | "all">("project");
  const all = projectId === null || scope === "all";
  const chats = useQuery(chatQueries.list(all ? {} : { projectId }));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 pt-3 pb-3">
      {projectId !== null && (
        <Tabs
          value={scope}
          onValueChange={(value) => {
            setScope(value === "all" ? "all" : "project");
          }}
          className="shrink-0"
        >
          <TabsList className="h-9 w-full">
            <TabsTrigger value="project">This project</TabsTrigger>
            <TabsTrigger value="all">All chats</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chats.isPending && <Spinner className="mx-auto my-4" />}
        {chats.isError && (
          <div className="flex flex-col items-start gap-2 px-1 text-sm">
            <p className="text-destructive">{chats.error.message}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void chats.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        )}
        {chats.data?.items.length === 0 && (
          <p className="px-1 text-sm text-muted-foreground">
            {all ? "No chats yet." : "No chats in this project yet."}
          </p>
        )}
        <ul className="flex flex-col">
          {chats.data?.items.map((chat) => (
            <li key={chat.id} className="flex items-center gap-1 rounded-lg hover:bg-accent">
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => {
                  onOpen(chat);
                }}
              >
                <span className="truncate text-sm font-medium">{chat.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {formatRelativeTime(chat.updatedAt)}
                  {all && chat.projectName !== null && ` · ${chat.projectName}`}
                  {projectDeleted(chat) && " · project deleted, read-only"}
                </span>
              </button>
              <ChatMenu chat={chat} onDeleted={onDeleted} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
