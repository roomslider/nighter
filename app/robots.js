import { getSiteUrl } from "../lib/site-url.js";

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/account",
        "/cart",
        "/current-order",
        "/kitchen",
        "/profile",
        "/rider",
        "/api"
      ]
    },
    sitemap: new URL("/sitemap.xml", getSiteUrl()).toString()
  };
}
