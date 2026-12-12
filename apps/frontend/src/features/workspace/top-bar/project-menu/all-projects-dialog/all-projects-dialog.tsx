import { useQuery } from "@tanstack/react-query";
import { PlusIcon, SearchIcon, StarIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { recentProjects, useOpenProject } from "@/features/workspace/use-open-project";
import { NewProjectDialog } from "../new-project-dialog/new-project-dialog";
import { CaseStudies } from "./case-studies/case-studies";
import { ProjectCard } from "./project-card/project-card";
import { shownProjects, type ProjectSort } from "./shown-projects.ts";

type AllProjectsDialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

/** The user's projects as cards, to open, add, rename or delete one; and, on a tab of their own, the case studies. */
export function AllProjectsDialog({ open, onOpenChange }: AllProjectsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-[54rem]">
        {/* Inside the content, which unmounts on closing, so each opening starts without a search. */}
        <AllProjects
          onOpened={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type Tab = "mine" | "case-studies";

function AllProjects({ onOpened }: { onOpened: () => void }) {
  const open = useOpenProject();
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
      {tab === "mine" ? <MyProjects onOpened={onOpened} /> : <CaseStudies onOpened={onOpened} />}
    </>
  );
}

function MyProjects({ onOpened }: { onOpened: () => void }) {
  const projects = useQuery(recentProjects);
  const open = useOpenProject();
  const [creating, setCreating] = useState(false);
  // null while the search field is closed.
  const [search, setSearch] = useState<string | null>(null);
  const [sort, setSort] = useState<ProjectSort>("edited");
  const shown = shownProjects(projects.data?.items ?? [], search ?? "", sort);

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
          All ({projects.data?.total ?? 0})
        </span>
        <Button variant="ghost" size="sm" disabled>
          <StarIcon className="fill-primary text-primary" />
          Favourites
        </Button>
        <Button variant="ghost" size="sm" disabled>
          Shared with me
        </Button>
        <span className="flex-1" />
        {search !== null && (
          <Input
            aria-label="Project name"
            autoFocus
            autoComplete="off"
            value={search}
            className="h-8 w-48"
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Search projects"
          aria-pressed={search !== null}
          className="aria-pressed:bg-primary/10"
          onClick={() => {
            setSearch(search === null ? "" : null);
          }}
        >
          <SearchIcon />
        </Button>
        <NativeSelect
          aria-label="Sort"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as ProjectSort);
          }}
        >
          <NativeSelectOption value="edited">Last edited</NativeSelectOption>
          <NativeSelectOption value="name">Name</NativeSelectOption>
        </NativeSelect>
      </div>
      <ul className="-m-1 grid min-h-0 grid-cols-3 gap-4 overflow-y-auto p-1">
        <li>
          <button
            type="button"
            className="flex h-full min-h-48 w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-neutral-300 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 dark:border-border"
            onClick={() => {
              setCreating(true);
            }}
          >
            <PlusIcon className="size-7 rounded-full bg-primary/10 p-1.5 text-primary" />
            Create New Project
          </button>
        </li>
        {shown.map((project) => (
          <li key={project.id}>
            <ProjectCard
              project={project}
              active={open.status === "open" && open.project.id === project.id}
              onOpened={onOpened}
            />
          </li>
        ))}
      </ul>
      <NewProjectDialog open={creating} onOpenChange={setCreating} onCreated={onOpened} />
    </>
  );
}
