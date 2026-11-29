import type { MetadataRoute } from "next";

import { getAllLessonSlugs } from "@/lib/content";
import { listDeveloperToolSlugs } from "@/lib/developer-tools";
import { listPublicEvents } from "@/lib/events/repository";
import { availableRoadmaps } from "@/lib/landing-data";
import { getAllProjects } from "@/lib/projects/catalog";
import { siteConfig } from "@/lib/site-config";
import { getSiteUrl } from "@/lib/supabase/env";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getSiteUrl() || siteConfig.url;
  const lastModified = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    "",
    "/roadmaps",
    "/projects",
    "/sign-in",
    "/privacy",
    "/terms",
    "/credits",
    "/support",
    "/builders",
    "/developer-tools",
    "/events",
  ].map((path) => ({
    url: `${base}${path}`,
    lastModified,
    changeFrequency: "weekly",
    priority: path === "" ? 1 : 0.7,
  }));

  const developerToolRoutes: MetadataRoute.Sitemap = listDeveloperToolSlugs().map(
    (slug) => ({
      url: `${base}/developer-tools/${slug}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.65,
    }),
  );

  // DB-backed; a database hiccup drops these entries rather than the sitemap.
  const eventRoutes: MetadataRoute.Sitemap = await listPublicEvents()
    .then((events) =>
      events
        .filter((event) => event.status === "published")
        .map((event) => ({
          url: `${base}/events/${event.slug}`,
          lastModified: new Date(event.updatedAt),
          changeFrequency: "weekly" as const,
          priority: 0.6,
        })),
    )
    .catch(() => []);

  const roadmapRoutes: MetadataRoute.Sitemap = availableRoadmaps.map((roadmap) => ({
    url: `${base}/roadmaps/${roadmap.slug}`,
    lastModified,
    changeFrequency: "weekly",
    priority: 0.85,
  }));

  const lessonRoutes: MetadataRoute.Sitemap = getAllLessonSlugs().map(
    ({ roadmap, lesson }) => ({
      url: `${base}/roadmaps/${roadmap}/lessons/${lesson}`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.75,
    }),
  );

  const projectRoutes: MetadataRoute.Sitemap = getAllProjects().map((project) => ({
    url: `${base}/projects/${project.slug}`,
    lastModified,
    changeFrequency: "monthly",
    priority: 0.6,
  }));

  return [
    ...staticRoutes,
    ...developerToolRoutes,
    ...eventRoutes,
    ...roadmapRoutes,
    ...lessonRoutes,
    ...projectRoutes,
  ];
}
