import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { CaseStudies } from "./case-studies/case-studies";
import { MyProjects } from "./my-projects/my-projects";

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

type Tab = "mine" | "case-studies";

function AllProjects({ onOpened }: { onOpened: () => void }) {
  const open = useOpenProject();
  const openId = open.status === "open" ? open.project.id : null;
  // On the tab that holds what is open.
  const [tab, setTab] = useState<Tab>(open.status === "open" && open.scope !== "personal" ? "case-studies" : "mine");

  return (
    <>
      <DialogTitle className="sr-only">Projects</DialogTitle>
      <Tabs
        value={tab}
        onValueChange={(value: Tab) => {
          setTab(value);
        }}
      >
        <TabsList variant="line" className="w-full justify-start border-b">
          <TabsTrigger value="mine" className="flex-none px-3 text-base data-active:text-primary">
            My Projects
          </TabsTrigger>
          <TabsTrigger value="case-studies" className="flex-none px-3 text-base data-active:text-primary">
            Case Studies
          </TabsTrigger>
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
