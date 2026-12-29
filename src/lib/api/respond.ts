import { NextResponse } from "next/server";

/** Standard JSON helpers so all routes return a consistent shape. */

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(
  code: string,
  status: number,
  message?: string,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message: message ?? code } },
    { status },
  );
}

export const unauthorized = () => fail("unauthorized", 401);
export const forbidden = () => fail("forbidden", 403);
export const notFound = () => fail("not_found", 404);
export const badRequest = (message?: string) =>
  fail("bad_request", 400, message);

/**
 * Wrap a handler so unexpected errors return a generic 500 (no stack traces or
 * internal paths leak to the client) while the details are logged server-side.
 */
export async function guard(
  handler: () => Promise<Response>,
): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    console.error("api_error", message);

    return fail("server_error", 500);
  }
}
