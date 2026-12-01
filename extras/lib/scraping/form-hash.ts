/**
 * Form hash module for change detection.
 * Generates SHA-256 hash of form structure to detect when re-analysis is needed.
 */

import * as cheerio from 'cheerio';
import type { Element } from 'domhandler';
import { createHash } from 'crypto';

/**
 * Computes a SHA-256 hash of form-relevant HTML structure.
 * Excludes dynamic values (CSRF tokens, timestamps) to avoid false positives.
 */
export function computeFormHash(html: string): string {
  const $ = cheerio.load(html);

  const structureElements: string[] = [];

  // Extract form structure (not values)
  $('form').each((_, form) => {
    const $form = $(form);
    structureElements.push(`form:${$form.attr('id') || ''}:${$form.attr('action') || ''}`);
  });

  // Extract field structure
  $('input, select, textarea').each((_, el) => {
    const $el = $(el);
    const element = el as Element;
    const tagName = element.tagName;
    const type = $el.attr('type') || '';
    const name = $el.attr('name') || '';
    const id = $el.attr('id') || '';

    // Skip hidden fields with dynamic-looking names (CSRF, tokens)
    if (type === 'hidden' && (name.includes('token') || name.includes('csrf') || name.includes('_'))) {
      return;
    }

    structureElements.push(`${tagName}:${type}:${name}:${id}`);
  });

  // Sort for consistent ordering
  structureElements.sort();

  const content = structureElements.join('|');
  return createHash('sha256').update(content).digest('hex');
}
