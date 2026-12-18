import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

export async function getRequestUser(request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (token) {
    if (!url || !key) throw new Error("Supabase authentication is not configured.");

    const client = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data, error } = await client.auth.getUser(token);
    if (error) throw new Error("The supplied access token is invalid.");
    return data.user;
  }

  const cookieHeader = request.headers.get("cookie") || "";
  const cookies = cookieHeader.split(";").map((part) => {
    const separator = part.indexOf("=");
    return separator < 0
      ? null
      : { name: part.slice(0, separator).trim(), value: part.slice(separator + 1).trim() };
  }).filter(Boolean);
  if (!cookies.some(({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name))) return null;
  if (!url || !key) throw new Error("Supabase authentication is not configured.");

  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => cookies,
      setAll: () => {}
    }
  });
  const { data, error } = await client.auth.getUser();
  if (error) throw new Error("The saved account session is invalid.");
  return data.user;
}

export async function requireRole(request, roles, permissionMessage = "You do not have permission to access this resource.") {
  let user;
  try {
    user = await getRequestUser(request);
  } catch (error) {
    return { response: Response.json({ error: error.message }, { status: 401 }) };
  }
  if (!user) {
    return { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
  }
  if (!roles.includes(user.app_metadata?.role)) {
    return { response: Response.json({ error: permissionMessage }, { status: 403 }) };
  }
  return { user };
}

export async function requireAdmin(request) {
  return requireRole(request, ["admin"], "Admin access required.");
}

export function hasActiveCustomerBlock(user) {
  return user?.app_metadata?.nighters_customer_blocked === true;
}

export async function requireCustomer(request) {
  let user;
  try {
    user = await getRequestUser(request);
  } catch (error) {
    return { response: Response.json({ error: error.message }, { status: 401 }) };
  }
  if (!user) {
    return { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };
  }
  const role = user.app_metadata?.role;
  if (role && role !== "customer") {
    return { response: Response.json({ error: "Customer access required." }, { status: 403 }) };
  }
  if (hasActiveCustomerBlock(user)) {
    return { response: Response.json({ error: "This customer account is blocked." }, { status: 403 }) };
  }
  return { user };
}
