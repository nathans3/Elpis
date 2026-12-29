import { cookies } from "next/headers";
import { DEMO_COOKIE, DEMO_COOKIE_VALUE } from "./constants";
import { demoEnabled } from "./enabled";

export function isDemoSession(): boolean {
  return demoEnabled && cookies().get(DEMO_COOKIE)?.value === DEMO_COOKIE_VALUE;
}

export function demoCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  };
}
