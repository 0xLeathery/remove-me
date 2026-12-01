/**
 * HTML parser module using Cheerio.
 * Extracts form elements and surrounding context for LLM analysis.
 */

import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

export interface FormField {
  tagName: string;          // 'input', 'select', 'textarea'
  type: string | null;      // input type attribute
  id: string | null;
  name: string | null;
  placeholder: string | null;
  label: string | null;     // Associated label text
  required: boolean;
  options: string[];        // For select elements
}

export interface FormContext {
  forms: FormInfo[];
  standaloneFields: FormField[];  // Fields outside form tags
  fieldCount: number;
  hasFormElements: boolean;
  cleanedHtml: string;      // Relevant HTML for LLM (max 50k chars)
}

export interface FormInfo {
  id: string | null;
  action: string | null;
  method: string | null;
  fields: FormField[];
}

/**
 * Extracts form context from HTML for LLM analysis.
 * Finds forms, inputs, selects, textareas and their labels.
 */
export function extractFormContext(html: string): FormContext {
  const $ = cheerio.load(html);

  const forms: FormInfo[] = [];
  const standaloneFields: FormField[] = [];
  let cleanedHtml = '';

  // Process each form
  $('form').each((_, formEl) => {
    const $form = $(formEl);
    const formInfo: FormInfo = {
      id: $form.attr('id') || null,
      action: $form.attr('action') || null,
      method: $form.attr('method') || null,
      fields: [],
    };

    // Extract fields within form
    $form.find('input, select, textarea').each((_, fieldEl) => {
      const field = extractField($, fieldEl as Element);
      formInfo.fields.push(field);
    });

    forms.push(formInfo);
    cleanedHtml += $.html(formEl);
  });

  // Find standalone fields (not inside form tags)
  $('input, select, textarea').each((_, fieldEl) => {
    const $field = $(fieldEl);
    // Skip if inside a form
    if ($field.closest('form').length > 0) return;

    standaloneFields.push(extractField($, fieldEl as Element));
    // Include parent element for context
    const $parent = $field.parent();
    cleanedHtml += $.html($parent);
  });

  const fieldCount = forms.reduce((acc, f) => acc + f.fields.length, 0) + standaloneFields.length;

  return {
    forms,
    standaloneFields,
    fieldCount,
    hasFormElements: fieldCount > 0,
    cleanedHtml: cleanedHtml.slice(0, 50000), // Limit for token budget
  };
}

/**
 * Extracts field information including associated label.
 */
function extractField($: CheerioAPI, el: Element): FormField {
  const $el = $(el);
  const id = $el.attr('id') || null;
  const name = $el.attr('name') || null;

  // Find associated label
  let label: string | null = null;
  if (id) {
    const $label = $(`label[for="${id}"]`);
    if ($label.length) {
      label = $label.text().trim();
    }
  }
  // Check for wrapping label
  if (!label) {
    const $parentLabel = $el.closest('label');
    if ($parentLabel.length) {
      label = $parentLabel.text().trim();
    }
  }
  // Check aria-label
  if (!label) {
    label = $el.attr('aria-label') || null;
  }

  // Get options for select elements
  const options: string[] = [];
  if (el.tagName === 'select') {
    $el.find('option').each((_, opt) => {
      const text = $(opt).text().trim();
      if (text) options.push(text);
    });
  }

  return {
    tagName: el.tagName,
    type: $el.attr('type') || null,
    id,
    name,
    placeholder: $el.attr('placeholder') || null,
    label,
    required: $el.attr('required') !== undefined || $el.attr('aria-required') === 'true',
    options,
  };
}
