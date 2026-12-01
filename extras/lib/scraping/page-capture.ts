/**
 * Page capture module using Playwright.
 * Captures HTML content and optional screenshots from JavaScript-rendered pages.
 */

import { chromium, type Browser } from 'playwright';

export interface PageCaptureResult {
  html: string;
  screenshot: string | null; // Base64-encoded JPEG, only if requested
  url: string;               // Final URL after redirects
  title: string;
  capturedAt: string;
}

export interface CaptureOptions {
  includeScreenshot?: boolean;
  timeout?: number;           // Default 30000ms
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
}

/**
 * Captures a page's HTML content and optional screenshot.
 * Handles JavaScript-rendered content via headless Chromium.
 *
 * IMPORTANT: Launches a new browser per request for serverless compatibility.
 * Browser is always closed in finally block to prevent memory leaks.
 */
export async function capturePage(
  url: string,
  options: CaptureOptions = {}
): Promise<PageCaptureResult> {
  const {
    includeScreenshot = false,
    timeout = 30000,
    waitUntil = 'networkidle',
  } = options;

  let browser: Browser | null = null;

  try {
    // Launch fresh browser instance (serverless-safe)
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });

    const page = await context.newPage();

    // Navigate to URL
    await page.goto(url, {
      waitUntil,
      timeout,
    });

    // Get final URL (after redirects)
    const finalUrl = page.url();

    // Get page title
    const title = await page.title();

    // Get full HTML content
    const html = await page.content();

    // Optional screenshot capture
    let screenshot: string | null = null;
    if (includeScreenshot) {
      const buffer = await page.screenshot({
        fullPage: true,
        type: 'jpeg',
        quality: 80,
      });
      screenshot = buffer.toString('base64');
    }

    return {
      html,
      screenshot,
      url: finalUrl,
      title,
      capturedAt: new Date().toISOString(),
    };
  } finally {
    // Always close browser to prevent memory leaks
    if (browser) {
      await browser.close();
    }
  }
}
