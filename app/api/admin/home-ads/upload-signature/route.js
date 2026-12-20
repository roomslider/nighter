import { createHash } from "node:crypto";
import { requireAdmin } from "../../../../../lib/auth.js";
import { jsonError } from "../../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    return jsonError("Cloudinary uploads are not configured on the server.", 503);
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "nighters/home-ads";
  const signature = createHash("sha1")
    .update(`folder=${folder}&timestamp=${timestamp}${apiSecret}`)
    .digest("hex");

  return Response.json({ cloudName, apiKey, folder, timestamp, signature }, {
    headers: { "Cache-Control": "no-store" }
  });
}
