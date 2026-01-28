/**
 * CAPTCHA Solver Module
 * Integrates with 2captcha API for automated CAPTCHA solving.
 */

import { Solver } from '@2captcha/captcha-solver';
import type { CaptchaData } from './form-filler';

// Create solver instance lazily to avoid runtime errors when API key is missing
let solver: Solver | null = null;

function getSolver(): Solver {
  if (!process.env.CAPTCHA_API_KEY) {
    throw new Error('CAPTCHA_API_KEY not configured');
  }
  if (!solver) {
    solver = new Solver(process.env.CAPTCHA_API_KEY);
  }
  return solver;
}

export interface CaptchaSolution {
  token: string;
  type: CaptchaData['type'];
}

/**
 * Solves a CAPTCHA using 2captcha API.
 * Returns the solution token to inject into the page.
 *
 * Pricing (as of research):
 * - reCAPTCHA v2: ~$2.99/1000
 * - reCAPTCHA v3: ~$2.99/1000
 * - Turnstile: ~$2.99/1000
 * - Image: ~$0.50/1000
 */
export async function solveCaptcha(
  data: CaptchaData,
  pageUrl: string
): Promise<CaptchaSolution> {
  const captchaSolver = getSolver();

  switch (data.type) {
    case 'recaptcha_v2': {
      if (!data.siteKey) throw new Error('siteKey required for reCAPTCHA v2');
      const result = await captchaSolver.recaptcha({
        pageurl: pageUrl,
        googlekey: data.siteKey,
      });
      return { token: result.data, type: 'recaptcha_v2' };
    }

    case 'recaptcha_v3': {
      if (!data.siteKey) throw new Error('siteKey required for reCAPTCHA v3');
      const result = await captchaSolver.recaptcha({
        pageurl: pageUrl,
        googlekey: data.siteKey,
        version: 'v3',
        min_score: 0.5,
        action: 'submit',
      });
      return { token: result.data, type: 'recaptcha_v3' };
    }

    case 'turnstile': {
      if (!data.siteKey) throw new Error('siteKey required for Turnstile');
      const result = await captchaSolver.cloudflareTurnstile({
        pageurl: pageUrl,
        sitekey: data.siteKey,
      });
      return { token: result.data, type: 'turnstile' };
    }

    case 'hcaptcha': {
      if (!data.siteKey) throw new Error('siteKey required for hCaptcha');
      const result = await captchaSolver.hcaptcha({
        pageurl: pageUrl,
        sitekey: data.siteKey,
      });
      return { token: result.data, type: 'hcaptcha' };
    }

    case 'image': {
      if (!data.imageBase64) throw new Error('imageBase64 required for image CAPTCHA');
      const result = await captchaSolver.imageCaptcha({
        body: data.imageBase64,
      });
      return { token: result.data, type: 'image' };
    }

    default:
      throw new Error(`Unsupported CAPTCHA type: ${data.type}`);
  }
}

/**
 * Injects CAPTCHA solution token into page.
 * Must be called before form submission.
 */
export async function injectCaptchaToken(
  page: import('playwright').Page,
  solution: CaptchaSolution
): Promise<void> {
  switch (solution.type) {
    case 'recaptcha_v2':
    case 'recaptcha_v3':
      await page.evaluate((token) => {
        // Find reCAPTCHA response textarea and set value
        const textarea = document.querySelector('[name="g-recaptcha-response"]') as HTMLTextAreaElement;
        if (textarea) {
          textarea.value = token;
        }
        // Also try callback if defined
        const win = window as unknown as { grecaptcha?: { callback?: (token: string) => void } };
        if (win.grecaptcha?.callback) {
          win.grecaptcha.callback(token);
        }
      }, solution.token);
      break;

    case 'turnstile':
      await page.evaluate((token) => {
        const input = document.querySelector('[name="cf-turnstile-response"]') as HTMLInputElement;
        if (input) {
          input.value = token;
        }
      }, solution.token);
      break;

    case 'hcaptcha':
      await page.evaluate((token) => {
        const textarea = document.querySelector('[name="h-captcha-response"]') as HTMLTextAreaElement;
        if (textarea) {
          textarea.value = token;
        }
      }, solution.token);
      break;

    case 'image':
      // Image CAPTCHA - token is the answer text, typically entered in an input field
      // This needs to be handled case-by-case in the form filler
      break;
  }
}
