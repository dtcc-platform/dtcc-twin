export type Tab = "mine" | "case-studies";

/** The dialog's tabs and the one it opens on, which holds what is open. Only a user has projects of their own. */
export function tabsFor({ loggedIn, caseStudyOpen }: { loggedIn: boolean; caseStudyOpen: boolean }): {
  tabs: Tab[];
  first: Tab;
} {
  if (!loggedIn) return { tabs: ["case-studies"], first: "case-studies" };
  return { tabs: ["mine", "case-studies"], first: caseStudyOpen ? "case-studies" : "mine" };
}
