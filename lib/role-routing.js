export function dashboardPathForRole(role) {
  if (role === "admin") return "/admin";
  if (role === "kitchen") return "/kitchen";
  if (role === "rider") return "/rider";
  return null;
}

export function landingPathForSession(session, fallback) {
  return dashboardPathForRole(session?.user?.app_metadata?.role) || fallback;
}
