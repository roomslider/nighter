import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import {
  DELIVERY_LOCATION_COOKIE,
  requiresDeliveryLocation
} from "./lib/delivery-location.js";
import { apiCorsHeaders } from "./lib/api-cors.js";

function redirectToLogin(request, response) {
  const loginUrl = new URL("/login", request.url);
  const searchParams = new URLSearchParams(request.nextUrl.searchParams);
  searchParams.delete("_rsc");
  const requestedPath = `${request.nextUrl.pathname}${searchParams.size ? `?${searchParams}` : ""}`;
  loginUrl.searchParams.set("next", requestedPath);

  const redirectResponse = NextResponse.redirect(loginUrl);
  for (const cookie of response.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  redirectResponse.cookies.set(DELIVERY_LOCATION_COOKIE, "", {
    maxAge: 0,
    path: "/"
  });
  return redirectResponse;
}

function redirectToLocation(request, response) {
  const redirectResponse = NextResponse.redirect(new URL("/location-setup", request.url));
  for (const cookie of response.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  return redirectResponse;
}

export async function proxy(request) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const origin = request.headers.get("origin");
    const corsHeaders = apiCorsHeaders(origin);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders ?? undefined
      });
    }

    const response = NextResponse.next({ request });
    if (corsHeaders) {
      for (const [name, value] of Object.entries(corsHeaders)) {
        response.headers.set(name, value);
      }
    }
    return response;
  }

  if (request.nextUrl.pathname === "/login") {
    return NextResponse.next({ request });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({ request });

  if (supabaseUrl && supabaseKey) {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        }
      }
    });

    const { data: { user }, error } = await supabase.auth.getUser();
    if (error && error.name !== "AuthSessionMissingError") {
      const status = Number(error.status || 0);
      if (status === 0 || status >= 500) {
        return NextResponse.json(
          { error: "Sign-in is temporarily unavailable. Please try again." },
          { status: 503 }
        );
      }
    }
    if (user) {
      const locationCookie = request.cookies.get(DELIVERY_LOCATION_COOKIE)?.value;
      if (
        request.nextUrl.pathname !== "/location-setup" &&
        requiresDeliveryLocation(user.app_metadata?.role) &&
        locationCookie !== user.id
      ) {
        return redirectToLocation(request, response);
      }
      return response;
    }
    if (error?.name === "AuthRetryableFetchError") {
      return NextResponse.json(
        { error: "Sign-in is temporarily unavailable. Please try again." },
        { status: 503 }
      );
    }
  }

  return redirectToLogin(request, response);
}

export const config = {
  matcher: [
    "/api/:path*",
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"
  ]
};
