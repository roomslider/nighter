export function getSiteUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const isLocalUrl = configuredUrl && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(configuredUrl);
  const deploymentHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const siteUrl = (!configuredUrl || (process.env.VERCEL && isLocalUrl)) && deploymentHost
    ? `https://${deploymentHost}`
    : configuredUrl || "http://localhost:4180";

  return new URL(siteUrl);
}
