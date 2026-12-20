const productionOrigins = new Set([
  "https://nighters.in",
  "https://www.nighters.in"
]);

export function apiCorsHeaders(origin) {
  if (typeof origin !== "string" || !origin) return null;

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }

  const isProductionOrigin = productionOrigins.has(origin);
  const isLocalDevelopmentOrigin =
    parsed.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
    !parsed.username &&
    !parsed.password &&
    parsed.pathname === "/" &&
    !parsed.search &&
    !parsed.hash;
  if (!isProductionOrigin && !isLocalDevelopmentOrigin) return null;

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type, Authorization",
    "Access-Control-Max-Age": "600",
    Vary: "Origin"
  };
}
