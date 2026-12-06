import { useMutation, useQuery } from "@tanstack/react-query";
import { authMutations, authQueries } from "@/api/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export function SessionsTab() {
  const sessions = useQuery(authQueries.sessions());
  const revoke = useMutation(authMutations.revokeSession());
  const logoutEverywhere = useMutation(authMutations.logoutEverywhere());

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">Everywhere you are logged in.</p>
      {sessions.isPending && <Spinner />}
      {sessions.isError && <p className="text-destructive">{sessions.error.message}</p>}
      {sessions.data && (
        <ul className="divide-y rounded-lg border">
          {sessions.data.items.map((session) => (
            <li key={session.id} className="flex items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{session.userAgent ?? "Unknown device"}</p>
                <p className="text-sm text-muted-foreground">
                  Last used {new Date(session.lastUsedAt).toLocaleString()}
                </p>
              </div>
              {session.current ? (
                <Badge variant="secondary">This device</Badge>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(session.id)}
                >
                  Log out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="destructive"
        className="self-start"
        disabled={logoutEverywhere.isPending}
        onClick={() => logoutEverywhere.mutate()}
      >
        Log out everywhere
      </Button>
    </div>
  );
}
