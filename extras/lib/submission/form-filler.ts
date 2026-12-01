/**
 * Form Filler Module
 * Playwright-based form automation with bot detection evasion.
 */

import { chromium, type Browser, type Page } from 'playwright';

export interface FormField {
  selector: string;
  value: string;
  type: 'text' | 'select' | 'checkbox' | 'radio' | 'file';
}

export interface FormSubmissionResult {
  success: boolean;
  finalUrl: string;
  pageTitle: string;
  error?: string;
  hasCaptcha?: boolean;
  captchaData?: CaptchaData;
}

export interface CaptchaData {
  type: 'recaptcha_v2' | 'recaptcha_v3' | 'turnstile' | 'hcaptcha' | 'image' | 'unknown';
  siteKey?: string;
  imageBase64?: string;
}

export interface FillFormOptions {
  url: string;
  fields: FormField[];
  submitSelector: string;
  timeout?: number;  // Default 30000
}

/**
 * Fills and submits a web form.
 * Launches fresh browser per request (serverless-safe).
 */
export async function fillAndSubmitForm(
  options: FillFormOptions
): Promise<FormSubmissionResult> {
  const { url, fields, submitSelector, timeout = 30000 } = options;
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });

    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout });

    // Check for CAPTCHA before filling
    const captchaData = await detectCaptcha(page);
    if (captchaData) {
      return {
        success: false,
        finalUrl: page.url(),
        pageTitle: await page.title(),
        hasCaptcha: true,
        captchaData,
      };
    }

    // Fill each field with human-like delays
    for (const field of fields) {
      await fillField(page, field);
      // Random delay between fields (100-400ms)
      await page.waitForTimeout(100 + Math.random() * 300);
    }

    // Submit and wait for navigation
    const submitButton = page.locator(submitSelector);
    await submitButton.waitFor({ state: 'visible', timeout: 5000 });

    // Click and wait for response
    await Promise.all([
      page.waitForURL('**/*', { timeout }),
      submitButton.click(),
    ]);

    // Check for CAPTCHA on result page
    const postSubmitCaptcha = await detectCaptcha(page);
    if (postSubmitCaptcha) {
      return {
        success: false,
        finalUrl: page.url(),
        pageTitle: await page.title(),
        hasCaptcha: true,
        captchaData: postSubmitCaptcha,
      };
    }

    return {
      success: true,
      finalUrl: page.url(),
      pageTitle: await page.title(),
    };
  } catch (error) {
    return {
      success: false,
      finalUrl: url,
      pageTitle: '',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

async function fillField(page: Page, field: FormField): Promise<void> {
  const locator = page.locator(field.selector);
  await locator.waitFor({ state: 'visible', timeout: 5000 });

  switch (field.type) {
    case 'text':
      await locator.fill(field.value);
      break;
    case 'select':
      await locator.selectOption(field.value);
      break;
    case 'checkbox':
    case 'radio':
      if (field.value === 'true') {
        await locator.check();
      } else {
        await locator.uncheck();
      }
      break;
    case 'file':
      // value is base64-encoded file content
      await locator.setInputFiles({
        name: 'document.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(field.value, 'base64'),
      });
      break;
  }
}

async function detectCaptcha(page: Page): Promise<CaptchaData | null> {
  // Check for reCAPTCHA v2
  const recaptchaV2 = await page.locator('.g-recaptcha').first().getAttribute('data-sitekey');
  if (recaptchaV2) {
    return { type: 'recaptcha_v2', siteKey: recaptchaV2 };
  }

  // Check for reCAPTCHA v3 (usually in script)
  const recaptchaV3 = await page.evaluate(() => {
    const scripts = Array.from(document.querySelectorAll('script'));
    for (const script of scripts) {
      const match = script.src?.match(/render=([^&]+)/);
      if (match) return match[1];
    }
    return null;
  });
  if (recaptchaV3) {
    return { type: 'recaptcha_v3', siteKey: recaptchaV3 };
  }

  // Check for Cloudflare Turnstile
  const turnstile = await page.locator('.cf-turnstile').first().getAttribute('data-sitekey');
  if (turnstile) {
    return { type: 'turnstile', siteKey: turnstile };
  }

  // Check for hCaptcha
  const hcaptcha = await page.locator('.h-captcha').first().getAttribute('data-sitekey');
  if (hcaptcha) {
    return { type: 'hcaptcha', siteKey: hcaptcha };
  }

  return null;
}
