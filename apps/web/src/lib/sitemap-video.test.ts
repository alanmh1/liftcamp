import { describe, expect, it } from "vitest";
import { videoSitemapXml } from "./sitemap-video";
import type { ExerciseDemo } from "./exercise-demos";
import type { SeoExercise } from "./public-catalog.functions";

function exercise(slug: string, over: Partial<SeoExercise> = {}): SeoExercise {
  return {
    slug,
    name: slug,
    equipment: "barbell",
    primary_muscle: "chest",
    all_primary_muscles: "chest",
    updated: "2026-06-01",
    lastmod: "2026-06-01",
    starting_weight_md: "The empty bar.",
    ...over,
  };
}

function demo(slug: string, seconds: number): ExerciseDemo {
  return {
    seconds,
    rendered: "2026-12-06",
    video: (b) => `https://cdn.test/${slug}-${b}.mp4?v=2026-12-06&x=1`,
    poster: (b) => `https://cdn.test/${slug}-${b}.webp?v=2026-12-06`,
  };
}

const DEMOS: Record<string, ExerciseDemo> = {
  "barbell-bench-press": demo("barbell-bench-press", 7.42),
  "farmers-walk": demo("farmers-walk", 8.6),
  // No beginner notes: noindex, so never in the sitemap.
  "cable-fly": demo("cable-fly", 9),
  // Canonical points elsewhere: never in the sitemap either.
  "barbell-full-squat": demo("barbell-full-squat", 9),
};
const demoFor = (slug: string) => DEMOS[slug] ?? null;

const exercises = [
  exercise("barbell-bench-press", { name: "Barbell Bench Press" }),
  exercise("farmers-walk", { name: "Farmer's Walk & Carry" }),
  exercise("cable-fly", { starting_weight_md: null }),
  exercise("barbell-full-squat"),
  // Indexable, but no demo.
  exercise("barbell-curl"),
];

describe("videoSitemapXml", () => {
  const xml = videoSitemapXml(exercises, demoFor);

  it("declares the video namespace", () => {
    expect(xml).toContain('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"');
  });

  it("lists only indexable pages with a demo", () => {
    const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      "https://liftcamp.app/exercises/barbell-bench-press",
      "https://liftcamp.app/exercises/farmers-walk",
    ]);
  });

  it("carries the VideoObject strings, the male files and whole seconds", () => {
    expect(xml).toContain("<video:title>Barbell Bench Press 3D demonstration</video:title>");
    expect(xml).toContain(
      "<video:description>A 3D model doing the Barbell Bench Press, rotating all the way around so you can see the form from every side. The highlighted muscles are the ones it works.</video:description>",
    );
    expect(xml).toContain(
      "<video:thumbnail_loc>https://cdn.test/barbell-bench-press-male.webp?v=2026-12-06</video:thumbnail_loc>",
    );
    expect(xml).toContain(
      "<video:content_loc>https://cdn.test/barbell-bench-press-male.mp4?v=2026-12-06&amp;x=1</video:content_loc>",
    );
    expect(xml).toContain("<video:duration>7</video:duration>");
    expect(xml).toContain("<video:duration>9</video:duration>");
    expect(xml).toContain("<video:publication_date>2026-12-06T08:00:00Z</video:publication_date>");
  });

  it("escapes names", () => {
    expect(xml).toContain(
      "<video:title>Farmer&apos;s Walk &amp; Carry 3D demonstration</video:title>",
    );
    expect(xml).not.toMatch(/Walk & Carry/);
  });
});
