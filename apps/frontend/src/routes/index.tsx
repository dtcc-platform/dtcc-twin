import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { authQueries } from "@/api/auth";
import { AuthDialog } from "@/features/auth/auth-dialog";
import { safeRedirect } from "@/features/auth/safe-redirect";
import { SettingsDialog } from "@/features/settings/settings-dialog";
import { rememberSelection, resolveSelection } from "@/features/workspace/resolve-selection";
import { Workspace } from "@/features/workspace/workspace";
import { workspaceSearchSchema } from "@/features/workspace/workspace-search";

export const Route = createFileRoute("/")({
  validateSearch: workspaceSearchSchema,
  // Here, not in an Effect: every navigation passes through, so the address always names what is open.
  beforeLoad: async ({ context, search, preload }) => {
    const selection = await resolveSelection(context.queryClient, search);
    if (!selection) return;
    const { project, version, area, personal } = selection;
    if (project !== search.project || version !== search.version || area !== search.area) {
      throw redirect({ to: "/", search: { ...search, project, version, area }, replace: true });
    }
    // Not a case study: opening one doesn't change where the user comes back to.
    if (!preload && personal) rememberSelection(context.queryClient, selection);
  },
  component: WorkspacePage,
});

function WorkspacePage() {
  const { auth, redirect: returnTo, settings } = Route.useSearch();
  const navigate = Route.useNavigate();
  const me = useQuery(authQueries.me());

  return (
    <main className="relative h-svh">
      <Workspace />
      <AuthDialog
        // Only for nobody: a logged-in user following an old `?auth=` link just sees the map.
        mode={me.data === null ? auth : undefined}
        onModeChange={(mode) => void navigate({ search: (search) => ({ ...search, auth: mode }), replace: true })}
        onClose={() =>
          void navigate({ search: ({ project, version, area }) => ({ project, version, area }), replace: true })
        }
        onDone={() => {
          if (returnTo) void navigate({ href: safeRedirect(returnTo), replace: true });
          else void navigate({ search: ({ project, version, area }) => ({ project, version, area }), replace: true });
        }}
      />
      <SettingsDialog
        tab={me.data ? settings : undefined}
        onTabChange={(tab) => void navigate({ search: (search) => ({ ...search, settings: tab }), replace: true })}
        onClose={() => void navigate({ search: (search) => ({ ...search, settings: undefined }), replace: true })}
      />
    </main>
  );
}
