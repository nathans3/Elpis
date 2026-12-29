import { test, expect } from "@playwright/test";

/** Smoke test for the public surface. Run with: npm run test:e2e */
test("landing renders", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("sign-in page is reachable", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel(/email/i)).toBeVisible();
});
