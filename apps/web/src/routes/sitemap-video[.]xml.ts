import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { getSeoCatalog } from "@/lib/public-catalog.functions";
import { videoSitemapXml } from "@/lib/sitemap-video";

// The 3D demo loops, one entry per indexable exercise page that has one.
// Which pages qualify, and every string, live in src/lib/sitemap-video.ts.
export const Route = createFileRoute("/sitemap-video.xml")({
  server: {
    handlers: {
      GET: async () => {
        const catalog = await getSeoCatalog();
        const xml = videoSitemapXml(catalog.exercises);
        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
