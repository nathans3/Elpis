import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";
import { getPetition } from "@/lib/db/repository";
import { isDemoSession } from "@/lib/demo/session";
import { createDemoClient } from "@/lib/demo/store";
import { DEMO_USER_ID } from "@/lib/demo/constants";
import { isSupabaseConfigured } from "@/lib/env";

export interface AuthedContext {
  db: SupabaseClient;
  userId: string;
}

/**
 * Resolve the current authenticated user from request cookies. Returns null if
 * not signed in. Uses getUser() (validated against the auth server), not the
 * unverified session, so route handlers can trust the id.
 *
 * A local demo session cookie is accepted so the product can be explored
 * without a configured Supabase project.
 */
export async function getAuth(): Promise<AuthedContext | null> {
  if (isDemoSession()) {
    return {
      db: createDemoClient() as unknown as SupabaseClient,
      userId: DEMO_USER_ID,
    };
  }

  if (!isSupabaseConfigured()) {
    return null;
  }

  const db = createServerSupabase();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();

  if (error || !user) {
    return null;
  }

  return { db, userId: user.id };
}

/**
 * Ensure the current user owns the petition. Returns the auth context on
 * success, or null when unauthenticated / unauthorized. RLS is the real
 * enforcement layer; this is an explicit early guard for clearer API errors.
 */
export async function requirePetitionOwner(
  petitionId: string,
): Promise<AuthedContext | null> {
  const auth = await getAuth();

  if (!auth) {
    return null;
  }

  const petition = await getPetition(auth.db, petitionId);

  if (!petition || petition.ownerId !== auth.userId) {
    return null;
  }

  return auth;
}
