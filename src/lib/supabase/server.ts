import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv, serverEnv } from "@/lib/env";

/**
 * Server Supabase client bound to the request's auth cookies. Row-Level
 * Security enforces per-user access; this client acts as the signed-in user.
 */
export function createServerSupabase() {
  const cookieStore = cookies();

  return createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[],
      ) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // `set` throws in Server Components; middleware refreshes the session.
        }
      },
    },
  });
}

/**
 * Privileged client using the service role key for trusted server operations
 * (e.g. signed upload URLs). NEVER import this into client code. Guarded so it
 * fails loudly if the key is missing.
 */
export function createServiceSupabase() {
  if (serverEnv.serviceRoleKey.length === 0) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  }

  return createServerClient(publicEnv.supabaseUrl, serverEnv.serviceRoleKey, {
    cookies: {
      getAll() {
        return [];
      },
      setAll() {
        // Service client is stateless; no cookie propagation.
      },
    },
  });
}
