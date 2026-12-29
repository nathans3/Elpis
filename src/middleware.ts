import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { publicEnv, isSupabaseConfigured } from "@/lib/env";
import { DEMO_COOKIE, DEMO_COOKIE_VALUE } from "@/lib/demo/constants";
import { demoEnabled } from "@/lib/demo/enabled";

/**
 * Refresh the Supabase auth session on each request and gate the authenticated
 * app area. Public routes (landing, auth) are always allowed. A demo cookie
 * is treated as a valid local session.
 */
export async function middleware(request: NextRequest) {
  const response = NextResponse.next({ request });
  const { pathname } = request.nextUrl;
  const isProtected =
    pathname.startsWith("/dashboard") || pathname.startsWith("/petitions");

  const isDemo =
    demoEnabled && request.cookies.get(DEMO_COOKIE)?.value === DEMO_COOKIE_VALUE;

  if (isProtected && isDemo) {
    return response;
  }

  if (!isSupabaseConfigured()) {
    if (isProtected) {
      const redirectUrl = new URL("/login", request.url);
      redirectUrl.searchParams.set("next", pathname);

      return NextResponse.redirect(redirectUrl);
    }

    return response;
  }

  const supabase = createServerClient(
    publicEnv.supabaseUrl,
    publicEnv.supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: {
            name: string;
            value: string;
            options: CookieOptions;
          }[],
        ) {
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtected && !user) {
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("next", pathname);

    return NextResponse.redirect(redirectUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
