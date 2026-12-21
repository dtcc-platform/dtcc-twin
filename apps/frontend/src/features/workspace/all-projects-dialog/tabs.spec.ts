import { describe, expect, it } from "vitest";
import { tabsFor } from "./tabs.ts";

describe("tabsFor", () => {
  it("gives a user both tabs, starting on their own projects", () => {
    expect(tabsFor({ loggedIn: true, caseStudyOpen: false })).toEqual({
      tabs: ["mine", "case-studies"],
      first: "mine",
    });
  });

  it("starts a user on the case studies while one of them is open", () => {
    expect(tabsFor({ loggedIn: true, caseStudyOpen: true })).toEqual({
      tabs: ["mine", "case-studies"],
      first: "case-studies",
    });
  });

  it("gives nobody logged in only the case studies, with one open or not", () => {
    const onlyCaseStudies = { tabs: ["case-studies"], first: "case-studies" };
    expect(tabsFor({ loggedIn: false, caseStudyOpen: false })).toEqual(onlyCaseStudies);
    expect(tabsFor({ loggedIn: false, caseStudyOpen: true })).toEqual(onlyCaseStudies);
  });
});
