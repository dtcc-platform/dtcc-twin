import type { Dataset } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { datasetQueries } from "@/api/datasets";
import { CountBadge } from "@/components/common/count-badge";
import { FloatingCard } from "@/components/common/floating-card";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Spinner } from "@/components/ui/spinner";
import { catalogue, searchDatasets, type CatalogueKind } from "./catalogue.ts";
import { DatasetForm } from "./dataset-form.tsx";
import { groupDatasets } from "./dataset-groups.ts";
import { useAddedDatasets } from "./use-added-datasets.ts";

const titles: Record<CatalogueKind, string> = { datasets: "Datasets", simulations: "Simulations" };
const emptyTexts: Record<CatalogueKind, string> = {
  datasets: "No Datasets available",
  simulations: "No simulations available",
};

/** The Datasets or the simulations the engine can run; choosing one shows it in the same panel. */
export function DatasetsPanel({ kind, onClose }: { kind: CatalogueKind; onClose: () => void }) {
  const query = useQuery(datasetQueries.list());
  const [selectedName, setSelectedName] = useState<string | null>(null);
  // Here, not in the list, so it stays while a Dataset is open.
  const [search, setSearch] = useState("");
  const selected = query.data?.items.find((dataset) => dataset.name === selectedName);

  if (selected) {
    return (
      <FloatingCard
        title={selected.title}
        tour={kind}
        onClose={onClose}
        onBack={() => {
          setSelectedName(null);
        }}
      >
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted-foreground">{selected.description}</p>
          <DatasetForm key={selected.name} dataset={selected} />
        </div>
      </FloatingCard>
    );
  }

  return (
    <FloatingCard title={titles[kind]} description="Description" tour={kind} onClose={onClose}>
      {query.isPending && <Spinner className="mx-auto my-4" />}
      {query.isError && (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="text-destructive">{query.error.message}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {query.isSuccess && (
        <div className="flex min-h-0 flex-col gap-2 pt-1">
          <Tabs defaultValue="core" className="shrink-0">
            <TabsList className="h-9 w-full">
              <TabsTrigger value="core" className="font-semibold">
                DTCC CORE
              </TabsTrigger>
              <TabsTrigger value="uploads" disabled>
                My uploads
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative shrink-0 border-b pb-3">
            <SearchIcon
              aria-hidden
              className="pointer-events-none absolute top-[1.125rem] left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Search Datasets"
              placeholder="Search"
              autoComplete="off"
              value={search}
              className="h-9 pl-8"
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
          </div>
          {/* Only the list scrolls, under the tabs and search; out to the card's edges, so its scrollbar sits there. */}
          <div className="-mx-4 min-h-0 overflow-y-auto px-4">
            <DatasetList
              kind={kind}
              datasets={catalogue(query.data.items, kind)}
              search={search}
              onSelect={setSelectedName}
            />
          </div>
        </div>
      )}
    </FloatingCard>
  );
}

type DatasetListProps = {
  kind: CatalogueKind;
  datasets: Dataset[];
  search: string;
  onSelect: (name: string) => void;
};

function DatasetList({ kind, datasets, search, onSelect }: DatasetListProps) {
  const added = useAddedDatasets();
  if (datasets.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyTexts[kind]}</p>;
  }
  const searching = search.trim() !== "";

  return (
    <div className="-mx-2 flex flex-col">
      {groupDatasets(searchDatasets(datasets, search)).map((group, index) => (
        // Keyed on searching too, so a search opens every group with matches and clearing it folds them back.
        <Collapsible
          key={`${group.title}-${String(searching)}`}
          defaultOpen={searching || index === 0}
          className="border-b py-1 last:border-b-0"
        >
          <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 [&>svg]:transition-transform data-panel-open:[&>svg]:rotate-90">
            <ChevronRightIcon className="size-4 shrink-0" />
            {group.title}
            <CountBadge count={group.datasets.length} />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col pb-1 pl-6">
              {group.datasets.map((dataset) => (
                <li key={dataset.name}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                    onClick={() => {
                      onSelect(dataset.name);
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{dataset.title}</span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">{dataset.description}</span>
                    </span>
                    {added.has(dataset.name) && (
                      <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary dark:bg-primary/20">
                        Added
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  );
}
