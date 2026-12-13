export function dashboardPathForRole(role) {
  if (role === "admin") return "/admin";
  if (role === "kitchen") return "/kitchen";
  if (role === "rider") return "/rider";
  if (role === "customer") return "/account";
  return null;
}

export function landingPathForSession(session, fallback) {
  const role = session?.user?.app_metadata?.role;
  if (role === "customer") return fallback;
  return dashboardPathForRole(role) || fallback;
}

export function safeLoginReturnPath(requested, origin) {
  if (typeof requested !== "string" || !requested.startsWith("/") || requested.startsWith("//")) {
    return "/";
  }

  try {
    const destination = new URL(requested, origin);
    if (
      destination.origin !== origin ||
      destination.pathname === "/login" ||
      destination.pathname === "/api" ||
      destination.pathname.startsWith("/api/")
    ) {
      return "/";
    }
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/";
  }
}
