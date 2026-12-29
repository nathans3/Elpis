import "server-only";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isChallengePage } from "./scimago";

/**
 * Print a web page to PDF with headless Chromium (playwright-core) so it can
 * be filed as an exhibit. The page is printed exactly as served: nothing is
 * highlighted or altered. Before the PDF is accepted, the rendered text must
 * contain every `mustContain` string (e.g. the journal title and the total
 * number of journals), so a wrong or partial page is never filed.
 *
 * Bot-protection challenges are reported as "blocked" and never worked around.
 */

export type CaptureResult =
  | { status: "ok"; bytes: Uint8Array; capturedAt: string }
  | { status: "blocked" }
  | { status: "mismatch"; missing: string[] }
  | { status: "unavailable"; reason: string };

export interface CaptureOptions {
  mustContain: string[];
  /** Footer line printed on every page (URL + capture time). */
  footer?: string;
}

interface MinimalPage {
  goto(url: string, options: Record<string, unknown>): Promise<{ status(): number } | null>;
  evaluate<T>(fn: () => T): Promise<T>;
  emulateMedia(options: { media: "print" | "screen" }): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  content(): Promise<string>;
  innerText(selector: string): Promise<string>;
  pdf(options: Record<string, unknown>): Promise<Buffer>;
  waitForLoadState(state: "networkidle", options: { timeout: number }): Promise<void>;
}

interface MinimalBrowser {
  newPage(): Promise<MinimalPage>;
  close(): Promise<void>;
}

/**
 * Headless browsers already downloaded by Playwright on this machine (any
 * version), newest first: used when the version playwright-core expects is
 * not installed, so pages are still printed instead of silently falling back
 * to text printouts.
 */
export function cachedBrowsers(): string[] {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), "Library", "Caches", "ms-playwright"),
    join(homedir(), ".cache", "ms-playwright"),
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "ms-playwright") : undefined,
  ].filter((root): root is string => Boolean(root) && existsSync(root!));
  const found: string[] = [];

  for (const root of roots) {
    for (const dir of readdirSync(root).filter((name) => /^chromium(_headless_shell)?-\d+$/.test(name)).sort().reverse()) {
      for (const candidate of [
        join(root, dir, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
        join(root, dir, "chrome-headless-shell-mac-x64", "chrome-headless-shell"),
        join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell"),
        join(root, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        join(root, dir, "chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium"),
        join(root, dir, "chrome-linux", "chrome"),
        join(root, dir, "chrome-win", "chrome.exe"),
      ]) {
        if (existsSync(candidate)) found.push(candidate);
      }
    }
  }

  return found;
}

let workingPath: string | null | undefined;

async function launch(): Promise<MinimalBrowser> {
  // webpackIgnore keeps the (optional, server-only) browser out of the bundle.
  const mod = (await import(/* webpackIgnore: true */ "playwright-core")) as {
    chromium: { launch(options: Record<string, unknown>): Promise<MinimalBrowser> };
  };
  const configured = process.env.CHROMIUM_PATH || undefined;

  if (workingPath !== undefined) {
    return mod.chromium.launch({ headless: true, executablePath: workingPath ?? configured });
  }

  try {
    const browser = await mod.chromium.launch({ headless: true, executablePath: configured });
    workingPath = configured ?? null;

    return browser;
  } catch (error) {
    // The expected version is missing: try any browser Playwright already downloaded.
    for (const candidate of cachedBrowsers()) {
      try {
        const browser = await mod.chromium.launch({ headless: true, executablePath: candidate });
        workingPath = candidate;
        console.warn(`[capture] using the installed browser at ${candidate}; run "npx playwright install chromium-headless-shell" to install the expected version.`);

        return browser;
      } catch {
        // Try the next one.
      }
    }

    throw error;
  }
}

export type CaptureHealth = { ok: true; browser: string } | { ok: false; reason: string; fix: string };

/** Whether pages can be printed as PDFs here (shown to the user when not). */
export async function captureHealth(): Promise<CaptureHealth> {
  try {
    const browser = await launch();
    await browser.close().catch(() => undefined);

    return { ok: true, browser: workingPath ?? "default" };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message.split("\n")[0]! : "launch_failed",
      fix: "Pages are filed as text printouts until a browser is installed: run npx playwright install chromium-headless-shell (or set CHROMIUM_PATH).",
    };
  }
}

/** Tallest page printed as one sheet (PDF pages are limited to 200 inches). */
const MAX_SINGLE_PAGE_PX = 18_000;

/** Runs in the page: hides fixed or sticky overlays that are cookie or consent notices. */
export function hideConsentBanners(): number {
  const known = [
    "#onetrust-consent-sdk",
    "#onetrust-banner-sdk",
    "#CybotCookiebotDialog",
    "#cookie-banner",
    "#cookieConsent",
    ".cc-window",
    ".cookie-banner",
    ".cookie-consent",
    "[aria-label*='cookie' i]",
    "[id*='cookie' i][role='dialog']",
    "[class*='cookie' i][role='dialog']",
  ];
  let hidden = 0;
  const hide = (element: Element) => {
    (element as HTMLElement).style.setProperty("display", "none", "important");
    hidden += 1;
  };

  for (const selector of known) {
    document.querySelectorAll(selector).forEach(hide);
  }

  for (const element of Array.from(document.querySelectorAll("body *"))) {
    const style = window.getComputedStyle(element);

    if ((style.position === "fixed" || style.position === "sticky") && /\bcookies?\b|consent/i.test((element as HTMLElement).innerText ?? "") && (element as HTMLElement).innerText.length < 1500) {
      hide(element);
    }
  }

  return hidden;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function capturePagePdf(
  url: string,
  options: CaptureOptions,
): Promise<CaptureResult> {
  let browser: MinimalBrowser;

  try {
    browser = await launch();
  } catch (error) {
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message.split("\n")[0]! : "launch_failed",
    };
  }

  try {
    const page = await browser.newPage();
    // Some pages (single-page apps, analytics-heavy journals) never fall quiet:
    // wait for the page to load, then for the network to settle if it does.
    const response = await page.goto(url, { waitUntil: "load", timeout: 45_000 });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    const html = await page.content();

    if (isChallengePage(response?.status() ?? 0, html)) {
      return { status: "blocked" };
    }

    // Cookie and consent banners float over the page and would be printed in
    // the middle of its text: hide them (the page's own content is untouched).
    await page.evaluate(hideConsentBanners).catch(() => undefined);

    const text = (await page.innerText("body")).replace(/\s+/g, " ");
    const missing = options.mustContain.filter(
      (needle) => !text.toLowerCase().includes(needle.toLowerCase()),
    );

    if (missing.length > 0) {
      return { status: "mismatch", missing };
    }

    const capturedAt = new Date().toISOString();
    const footer = options.footer ?? `${url} — captured ${capturedAt}`;
    // One continuous page when it fits: a page break would otherwise split a
    // sentence and put the footer (and the site's fixed elements) inside it.
    await page.setViewportSize({ width: 816, height: 1056 }).catch(() => undefined);
    await page.emulateMedia({ media: "print" }).catch(() => undefined);
    const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)).catch(() => 0);
    const size = height > 0 && height <= MAX_SINGLE_PAGE_PX ? { width: "8.5in", height: `${height + 160}px` } : { format: "Letter" };
    const pdf = await page.pdf({
      ...size,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:8px;width:100%;padding:0 12mm;color:#444;">${escapeHtml(
        footer,
      )} — page <span class="pageNumber"></span>/<span class="totalPages"></span></div>`,
      margin: { top: "12mm", bottom: "16mm", left: "10mm", right: "10mm" },
    });

    return { status: "ok", bytes: new Uint8Array(pdf), capturedAt };
  } catch (error) {
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message.split("\n")[0]! : "capture_failed",
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}
