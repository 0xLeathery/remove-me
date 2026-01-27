/**
 * Prompt templates for broker page analysis.
 * Guides LLM to extract form fields and determine removal approach.
 */

import type { Broker } from '@/lib/brokers/types';

/**
 * System prompt that establishes the analysis context and rules.
 */
export const SYSTEM_PROMPT = `You are an expert at analyzing data broker opt-out pages. Your task is to examine a broker's removal/opt-out page and extract:

1. **Form Fields**: Identify all input fields, their types, labels, and whether they're required.
2. **Removal Method**: Determine how the opt-out is submitted (web form, email, phone, mail, document upload).
3. **Submit Action**: Identify how to submit the form (button click, form submit, or email).
4. **Special Requirements**: Note if login is required, documents need to be uploaded, or it's a multi-step process.

## Guidelines

### Field Mapping
- Map form fields to user profile fields when obvious (firstName, lastName, email, phone, address, etc.)
- Use "other" for fields that don't map to standard profile data
- Include hidden fields if they appear relevant to the submission

### Confidence Scoring
- 0.9-1.0: Clear form with obvious fields and submit button
- 0.7-0.9: Form exists but some ambiguity in field purposes
- 0.5-0.7: Partial form or unclear submission method
- 0.3-0.5: Page exists but form structure unclear
- 0.0-0.3: Cannot confidently identify opt-out form

### Special Cases
- If the page requires login/account creation, set requiresLogin: true
- If identity documents must be uploaded, set requiresDocument: true
- If there are multiple steps (confirm email, multiple pages), set multiStep: true
- For email-based opt-out, extract the email address and suggest a subject line

Be conservative with confidence scores. It's better to flag uncertainty than to produce incorrect mappings.`;

/**
 * Builds the user prompt with page content and broker context.
 */
export function buildAnalysisPrompt(params: {
  pageContent: string;
  isScreenshot: boolean;
  broker?: Broker;
  pageTitle?: string;
  pageUrl?: string;
}): string {
  const { pageContent, isScreenshot, broker, pageTitle, pageUrl } = params;

  let prompt = `Analyze this data broker opt-out page and extract the removal approach.\n\n`;

  // Add broker context if available
  if (broker) {
    prompt += `## Broker Information\n`;
    prompt += `- Name: ${broker.name}\n`;
    prompt += `- Domain: ${broker.domain}\n`;
    prompt += `- Category: ${broker.category}\n`;
    prompt += `- Known opt-out method: ${broker.optOutMethod}\n`;
    if (broker.notes) {
      prompt += `- Notes: ${broker.notes}\n`;
    }
    prompt += `\n`;
  }

  // Add page metadata
  if (pageTitle) {
    prompt += `## Page Title\n${pageTitle}\n\n`;
  }
  if (pageUrl) {
    prompt += `## Page URL\n${pageUrl}\n\n`;
  }

  // Add page content
  if (isScreenshot) {
    prompt += `## Page Screenshot\nThe following is a screenshot of the opt-out page. Analyze the visible form elements and text.\n\n`;
    prompt += `See the attached image.\n`;
  } else {
    prompt += `## Page HTML (Form Elements)\nThe following HTML contains the form elements and surrounding context from the opt-out page:\n\n`;
    prompt += `\`\`\`html\n${pageContent}\n\`\`\`\n`;
  }

  prompt += `\nAnalyze this page and provide the structured removal approach.`;

  return prompt;
}

/**
 * Prompt for re-analysis when form changes are detected.
 */
export function buildReanalysisPrompt(params: {
  pageContent: string;
  isScreenshot: boolean;
  previousApproach: string;
  broker?: Broker;
}): string {
  const { pageContent, isScreenshot, previousApproach, broker } = params;

  let prompt = `The opt-out form for this broker appears to have changed. Re-analyze and update the removal approach.\n\n`;

  prompt += `## Previous Approach\n\`\`\`json\n${previousApproach}\n\`\`\`\n\n`;

  prompt += `## Current Page Content\n`;
  if (isScreenshot) {
    prompt += `See the attached image.\n`;
  } else {
    prompt += `\`\`\`html\n${pageContent}\n\`\`\`\n`;
  }

  if (broker) {
    prompt += `\n## Broker: ${broker.name} (${broker.domain})\n`;
  }

  prompt += `\nAnalyze the current page and provide an updated removal approach. Note any significant changes from the previous approach.`;

  return prompt;
}
