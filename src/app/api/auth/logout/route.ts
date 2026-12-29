import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/demo/constants";
import { isSupabaseConfigured } from "@/lib/env";
import { createServerSupabase } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const response = NextResponse.redirect(new URL("/login", url.origin), {
    status: 303,
  });
  response.cookies.set(DEMO_COOKIE, "", { path: "/", maxAge: 0 });

  if (isSupabaseConfigured()) {
    try {
      const db = createServerSupabase();
      await db.auth.signOut();
    } catch {
      // Demo sessions have no Supabase user; ignore sign-out failures.
    }
  }

  return response;
}
