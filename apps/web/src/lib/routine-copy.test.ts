import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { publishedGuideSlugs } from "@/content/guides";
import { routineCopy, routineDisplayName, routineGuideSlugs } from "./routine-copy";

const JSON_PATH = path.resolve(import.meta.dirname, "../../../../docs/routine-guides.json");
const ALTERNATIVES_PATH = path.resolve(
  import.meta.dirname,
  "../../../../docs/exercise-alternatives.json",
);
const FIXTURE_PATH = path.resolve(
  import.meta.dirname,
  "../../../../packages/shared/src/__fixtures__/system-templates.json",
);

type GuideEntry = {
  keyword: string;
  titleSuffix: string;
  answer: string;
  metaDescription: string;
  sections: unknown[];
  faqs: unknown[];
  title?: string;
  heading?: string;
  displayName?: string;
  disclaimer?: string;
};

const doc = JSON.parse(readFileSync(JSON_PATH, "utf8")) as {
  routines: Record<string, GuideEntry>;
};
const copyOf = (slug: string) => routineCopy(slug, slug, 3, null);

describe("routine guide copy", () => {
  it("covers exactly the routines in docs/routine-guides.json", () => {
    expect(routineGuideSlugs().sort()).toEqual(Object.keys(doc.routines).sort());
    expect(Object.keys(doc.routines)).toHaveLength(5);
  });

  for (const [slug, entry] of Object.entries(doc.routines)) {
    it(`${slug} matches docs/routine-guides.json exactly`, () => {
      const copy = copyOf(slug);
      expect(copy.titleSuffix).toBe(entry.titleSuffix);
      expect(copy.answer).toBe(entry.answer);
      expect(copy.metaDescription).toBe(entry.metaDescription);
      expect(copy.metaDescription!.length).toBeLessThanOrEqual(155);
      expect(JSON.stringify(copy.faqs)).toBe(JSON.stringify(entry.faqs));
      expect(JSON.stringify(copy.sections)).toBe(JSON.stringify(entry.sections));
      expect(copy.title).toBe(entry.title);
      expect(copy.heading).toBe(entry.heading);
      expect(copy.displayName).toBe(entry.displayName);
      expect(copy.disclaimer).toBe(entry.disclaimer);
      if (copy.title !== undefined) expect(copy.title.length).toBeLessThanOrEqual(60);
    });
  }

  it("links only to pages that exist", () => {
    const rows = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as { program_slug: string }[];
    const slugs = new Set(rows.map((r) => r.program_slug));
    const alternatives = JSON.parse(readFileSync(ALTERNATIVES_PATH, "utf8")) as {
      pages: { base: string }[];
    };
    const bases = new Set(alternatives.pages.map((p) => p.base));
    const guides = new Set(publishedGuideSlugs());
    const hrefs = routineGuideSlugs().flatMap((slug) =>
      (copyOf(slug).sections ?? []).flatMap((s) => (s.links ?? []).map((l) => l.href)),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      const routine = /^\/routines\/([a-z0-9-]+)$/.exec(href);
      const alt = /^\/exercises\/([a-z0-9-]+)\/alternatives$/.exec(href);
      const guide = /^\/guides\/([a-z0-9-]+)$/.exec(href);
      if (routine) expect(slugs.has(routine[1]!), href).toBe(true);
      else if (alt) expect(bases.has(alt[1]!), href).toBe(true);
      else if (guide) expect(guides.has(guide[1]!), href).toBe(true);
      else expect(href, href).toBe("/plate-calculator#warm-up");
    }
  });

  it("puts a schedule section in every guide, for the day cards", () => {
    for (const slug of routineGuideSlugs()) {
      expect(
        copyOf(slug).sections?.some((s) => s.id === "schedule"),
        slug,
      ).toBe(true);
    }
  });

  it("leaves other routines without sections", () => {
    expect(copyOf("bro-split").sections).toBeUndefined();
    expect(copyOf("bro-split").metaDescription).toBeUndefined();
    expect(copyOf("bro-split").title).toBeUndefined();
    expect(copyOf("arnold-split").heading).toBeUndefined();
    expect(copyOf("arnold-split").displayName).toBeUndefined();
    expect(copyOf("arnold-split").disclaimer).toBeUndefined();
  });
});

describe("routineDisplayName", () => {
  it("takes the copy's displayName, else the program name", () => {
    expect(routineDisplayName("planet-fitness-workout-plan", "Smith Machine Full Body")).toBe(
      "Planet Fitness Workout Plan",
    );
    expect(routineDisplayName("arnold-split", "Arnold Split")).toBe("Arnold Split");
    expect(routineDisplayName("bro-split", "Bro Split")).toBe("Bro Split");
  });
});
