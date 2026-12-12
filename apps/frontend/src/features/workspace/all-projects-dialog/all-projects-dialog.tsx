import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { authQueries } from "@/api/auth";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { CaseStudies } from "./case-studies/case-studies";
import { MyProjects } from "./my-projects/my-projects";
import { tabsFor, type Tab } from "./tabs";

const titles: Record<Tab, string> = { mine: "My Projects", "case-studies": "Case Studies" };

/** The user's projects, and on a tab of their own the case studies, as cards to open one. */
export function AllProjectsDialog() {
  const browsing = useWorkspaceStore((state) => state.browsing);
  const { setBrowsing } = useWorkspaceStore((state) => state.actions);

  return (
    <Dialog
      open={browsing}
      onOpenChange={(open) => {
        setBrowsing(open);
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-[54rem]">
        {/* Inside the content, which unmounts on closing, so each opening starts on its tab without a search. */}
        <AllProjects
          onOpened={() => {
            setBrowsing(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function AllProjects({ onOpened }: { onOpened: () => void }) {
  const me = useQuery(authQueries.me());
  const open = useOpenProject();
  const openId = open.status === "open" ? open.project.id : null;
  const { tabs, first } = tabsFor({
    loggedIn: Boolean(me.data),
    caseStudyOpen: open.status === "open" && open.scope !== "personal",
  });
  const [chosen, setChosen] = useState(first);
  // Logging out with the dialog open leaves only the case studies.
  const tab = tabs.includes(chosen) ? chosen : first;

  return (
    <>
      <DialogTitle className="sr-only">{tabs.length > 1 ? "Projects" : titles[tab]}</DialogTitle>
      <Tabs
        value={tab}
        onValueChange={(value: Tab) => {
          setChosen(value);
        }}
      >
        <TabsList variant="line" className="w-full justify-start border-b">
          {tabs.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none px-3 text-base data-active:text-primary">
              {titles[value]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "mine" ? (
        <MyProjects openId={openId} onOpened={onOpened} />
      ) : (
        <CaseStudies openId={openId} onOpened={onOpened} />
      )}
    </>
  );
}
