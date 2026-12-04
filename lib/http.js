export function jsonError(message, status, details) {
  return Response.json({ error: message, ...(details ? { details } : {}) }, { status });
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
