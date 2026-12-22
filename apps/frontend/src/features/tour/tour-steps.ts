import type { Placement } from "react-joyride";

/** A panel the tour can open for a step. */
export type TourPanel = "workspace" | "datasets";

export type TourStep = {
  /** The `data-tour` name of the element the step highlights. */
  target: string;
  title: string;
  text: string;
  /** Where the popover sits beside the element. */
  placement: Placement;
  /** The panel that has to be open for the element to be on the page. */
  opens?: TourPanel;
  /** The room between the element and the ring around it, in pixels, where the default doesn't suit. */
  padding?: number;
};

export const tourSteps: TourStep[] = [
  {
    target: "project",
    title: "This is your project",
    text: "Everything saves automatically. Click the name to switch projects or open All projects.",
    placement: "right-start",
    // Out to the edges of the box the name sits in.
    padding: 7,
  },
  {
    target: "workspace",
    title: "Your workspace",
    text: "Versions, your area and map layers all live here, from top to bottom.",
    placement: "right",
    opens: "workspace",
  },
  {
    target: "versions",
    title: "Try ideas as versions",
    text: "Each version is a different idea for the same area. Click + to add one and compare them later.",
    placement: "right-start",
    opens: "workspace",
  },
  {
    target: "areas",
    title: "Your study area",
    text: "Click + to draw a rectangle or enter coordinates. One project studies one area.",
    placement: "right-start",
    opens: "workspace",
  },
  {
    target: "datasets",
    title: "Add data",
    text: "Open Data sets to add buildings, roads or terrain, or upload your own files. They show up as layers in your version.",
    placement: "left-start",
    opens: "datasets",
  },
];
