import { requireRole } from "../../../../lib/auth.js";
import { issueNativeRiderSession } from "../../../../lib/native-rider-session.js";
import { jsonError } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;
  const token = issueNativeRiderSession(access.user.id);
  if (!token) return jsonError("Native rider tracking is not configured.", 503);
  return Response.json({ token }, {
    headers: { "Cache-Control": "no-store" }
  });
}
