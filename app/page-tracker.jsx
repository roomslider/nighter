"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const PRIVATE_PATHS = ["/admin", "/kitchen", "/rider", "/api"];

export default function PageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || PRIVATE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return;
    const pagePath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
    fetch("/api/analytics/page-view", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pagePath }),
      keepalive: true
    }).then((response) => {
      if (!response.ok) throw new Error(`Analytics endpoint returned ${response.status}.`);
    }).catch((error) => {
      console.warn("Could not record this page view.", error);
    });
  }, [pathname]);

  return null;
}
