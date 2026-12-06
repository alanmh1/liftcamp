// The video sitemap (/sitemap-video.xml): one <url> per exercise page that has
// a 3D demo and is indexable. indexedExercises() is the same rule the main
// sitemap and the page's noindex use, so a noindexed page never appears here.
// Titles and descriptions are the page's VideoObject strings.

import type { SeoExercise } from "./public-catalog.functions";
import { indexedExercises } from "./sitemap";
import {
  demoDurationSeconds,
  demoUploadDate,
  demoVideoDescription,
  demoVideoTitle,
  exerciseDemo,
  type ExerciseDemo,
} from "./exercise-demos";

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function videoSitemapXml(
  exercises: SeoExercise[],
  demoFor: (slug: string) => ExerciseDemo | null = exerciseDemo,
  base = "https://liftcamp.app",
): string {
  const urls = indexedExercises(exercises).flatMap((e) => {
    const demo = demoFor(e.slug);
    if (!demo) return [];
    return [
      [
        `  <url>`,
        `    <loc>${base}/exercises/${e.slug}</loc>`,
        `    <video:video>`,
        `      <video:thumbnail_loc>${xmlEscape(demo.poster("male"))}</video:thumbnail_loc>`,
        `      <video:title>${xmlEscape(demoVideoTitle(e.name))}</video:title>`,
        `      <video:description>${xmlEscape(demoVideoDescription(e.name))}</video:description>`,
        `      <video:content_loc>${xmlEscape(demo.video("male"))}</video:content_loc>`,
        `      <video:duration>${demoDurationSeconds(demo)}</video:duration>`,
        `      <video:publication_date>${demoUploadDate(demo)}</video:publication_date>`,
        `    </video:video>`,
        `  </url>`,
      ].join("\n"),
    ];
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">`,
    ...urls,
    `</urlset>`,
  ].join("\n");
}
