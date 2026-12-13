import { useEffect } from "react";
import { EVENTS, Joyride, STATUS, type Step } from "react-joyride";
import { Spinner } from "@/components/ui/spinner";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { AllSetDialog } from "./all-set-dialog/all-set-dialog";
import { TourPopover } from "./tour-popover/tour-popover";
import { tourSteps, type TourPanel } from "./tour-steps.ts";

// A little longer than the panels on the right take to slide in.
const slideInMs = 250;

/** The guided tour of the open case study: its steps while it runs, then its closing dialog. */
export function Tour() {
  const running = useWorkspaceStore((state) => state.tour === "running");
  const { endTour } = useWorkspaceStore((state) => state.actions);

  // The browser's Back and Forward can take the case study from under the tour, so they end it.
  useEffect(() => {
    window.addEventListener("popstate", endTour);
    return () => {
      window.removeEventListener("popstate", endTour);
    };
  }, [endTour]);

  return (
    <>
      {/* Mounted only while the tour runs, so every run starts at the first step. */}
      {running && <TourSteps />}
      <AllSetDialog />
    </>
  );
}

/** One part of the page highlighted at a time, with a popover beside it. */
function TourSteps() {
  const { setPanelOpen, setRight, finishTour, endTour } = useWorkspaceStore((state) => state.actions);

  // Joyride shows a step once its `before` resolves, without waiting for the element as it does for other steps.
  const open: Record<TourPanel, () => Promise<void>> = {
    workspace: () => {
      setPanelOpen(true);
      return Promise.resolve();
    },
    datasets: () => {
      setRight("datasets");
      // Joyride measures the panel only once, so not before it has slid into place.
      return new Promise((resolve) => setTimeout(resolve, slideInMs));
    },
  };
  const steps = tourSteps.map(({ target, title, text, placement, opens, padding }): Step => {
    const step: Step = { target: `[data-tour="${target}"]`, title, content: text, placement };
    if (opens) step.before = open[opens];
    if (padding !== undefined) step.spotlightPadding = padding;
    return step;
  });

  return (
    <Joyride
      run
      continuous
      steps={steps}
      tooltipComponent={TourPopover}
      loaderComponent={TourLoader}
      // The last step's button leads on too, to the closing dialog.
      locale={{ last: "Next" }}
      options={{
        skipBeacon: true,
        blockTargetInteraction: true,
        overlayClickAction: false,
        // Esc ends the tour from the workspace's own key handler; Joyride's would only close the step.
        dismissKeyAction: false,
        closeButtonAction: "skip",
        // Long enough for the case study to open after "Take a tour".
        targetWaitTimeout: 10_000,
        spotlightPadding: 3,
        spotlightRadius: 16,
        offset: 7,
        arrowBase: 12,
        arrowSize: 6,
        arrowColor: "var(--popover)",
      }}
      styles={{
        spotlight: { className: "stroke-primary stroke-2 drop-shadow-[0_0_3px_var(--primary)]" },
        floater: { filter: "drop-shadow(0 4px 12px rgb(0 0 0 / 0.15))" },
      }}
      onEvent={({ type, status }) => {
        // Finished is past the last step, where only its Next leads: the X skips, and Esc ends the tour itself.
        if (type === EVENTS.TOUR_END && status === STATUS.FINISHED) finishTour();
        // Joyride would skip a step whose element never appears; the tour ends there instead.
        else if (type === EVENTS.TOUR_END || type === EVENTS.TARGET_NOT_FOUND) endTour();
      }}
    />
  );
}

/** What shows over the dimmed page while Joyride waits for a step's element. */
function TourLoader() {
  return <Spinner className="size-8 text-white" />;
}
