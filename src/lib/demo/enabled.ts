/**
 * The one-click demo keeps its data in local files, so it only works on a
 * single machine. Hosted deployments set NEXT_PUBLIC_DEMO_MODE="off": the demo
 * buttons become "Get started" (sign-up) and the demo session is not honoured.
 */
export const demoEnabled = process.env.NEXT_PUBLIC_DEMO_MODE !== "off";

/** Where the main call-to-action leads, and what it says. */
export const startHref = demoEnabled ? "/api/auth/demo" : "/signup";
export const startLabel = demoEnabled ? "Try the demo" : "Get started";
