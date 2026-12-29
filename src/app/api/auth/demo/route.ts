import { NextResponse } from "next/server";
import {
  DEMO_COOKIE,
  DEMO_COOKIE_VALUE,
} from "@/lib/demo/constants";
import { demoCookieOptions } from "@/lib/demo/session";
import { demoEnabled } from "@/lib/demo/enabled";

/** New users start on the dashboard, where they create or open a petition. */
const START_PATH = "/dashboard";

/**
 * One-click local demo login. Sets an httpOnly session cookie and opens the
 * dashboard (or a same-site `next` path).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);

  // Hosted sites have no shared demo store: send people to sign up instead.
  if (!demoEnabled) {
    return NextResponse.redirect(new URL("/signup", url.origin));
  }

  const requested = url.searchParams.get("next");
  // Same-site paths only: "//host" and "/\\host" would leave the site.
  const next =
    requested && /^\/(?![\/\\])/.test(requested) ? requested : START_PATH;

  const response = NextResponse.redirect(new URL(next, url.origin));
  response.cookies.set(DEMO_COOKIE, DEMO_COOKIE_VALUE, demoCookieOptions());

  return response;
}

export async function POST(request: Request) {
  return GET(request);
}
