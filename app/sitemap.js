import { getSiteUrl } from "../lib/site-url.js";

export default function sitemap() {
  const siteUrl = getSiteUrl();
  return [
    { path: "/", changeFrequency: "weekly", priority: 1 },
    { path: "/terms", changeFrequency: "yearly", priority: 0.4 },
    { path: "/privacy", changeFrequency: "yearly", priority: 0.4 },
    { path: "/refunds", changeFrequency: "yearly", priority: 0.4 },
    { path: "/delivery", changeFrequency: "yearly", priority: 0.4 },
    { path: "/contact", changeFrequency: "yearly", priority: 0.5 }
  ].map(({ path, ...entry }) => ({
    url: new URL(path, siteUrl).toString(),
    ...entry
  }));
}
