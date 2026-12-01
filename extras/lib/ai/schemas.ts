/**
 * Zod schemas for AI analysis structured output.
 * Used with AI SDK Output.object for constrained decoding.
 */

import { z } from 'zod';

/**
 * Profile field types that can be auto-filled from user data.
 */
export const ProfileFieldSchema = z.enum([
  'firstName',
  'lastName',
  'fullName',
  'email',
  'phone',
  'address',
  'city',
  'state',
  'zip',
  'dateOfBirth',
  'ssn_last4',
  'other',
]);

/**
 * Schema for a single form field mapping.
 */
export const FieldMappingSchema = z.object({
  htmlId: z.string().describe('The id attribute of the form field, or empty string if none'),
  htmlName: z.string().describe('The name attribute of the form field, or empty string if none'),
  label: z.string().describe('Human-readable label for the field (from label element, placeholder, or surrounding text)'),
  inputType: z.string().describe('The type of input: text, email, tel, textarea, select, checkbox, file, hidden, etc.'),
  required: z.boolean().describe('Whether the field is required for form submission'),
  profileField: ProfileFieldSchema.optional().describe('Which user profile field maps to this form field, if applicable'),
});

/**
 * Schema for the submit action (how to submit the form).
 */
export const SubmitActionSchema = z.object({
  type: z.enum(['button_click', 'form_submit', 'email_send']).describe('How to submit: click a button, submit form directly, or send email'),
  selector: z.string().optional().describe('CSS selector for the submit button (for button_click or form_submit)'),
  formSelector: z.string().optional().describe('CSS selector for the form element'),
  emailAddress: z.string().optional().describe('Email address to send opt-out request (for email_send type)'),
  emailSubject: z.string().optional().describe('Suggested email subject line'),
});

/**
 * Schema for removal method determination.
 */
export const RemovalMethodSchema = z.enum([
  'web_form',
  'email',
  'document_upload',
  'phone',
  'mail',
]).describe('The primary method for submitting opt-out request');

/**
 * Main schema for the removal approach analysis result.
 */
export const RemovalApproachSchema = z.object({
  removalMethod: RemovalMethodSchema,
  fields: z.array(FieldMappingSchema).describe('All form fields identified on the page'),
  submitAction: SubmitActionSchema,
  confidence: z.number()
    .min(0)
    .max(1)
    .describe('Confidence score for this analysis (0.0 to 1.0). Lower if form is unclear or page may have changed.'),
  notes: z.string().optional().describe('Additional context, warnings, or special instructions for this broker'),
  requiresLogin: z.boolean().describe('Whether the opt-out process requires creating an account or logging in'),
  requiresDocument: z.boolean().describe('Whether the opt-out requires uploading identity documents'),
  multiStep: z.boolean().describe('Whether this is a multi-step process (e.g., confirmation email, multiple pages)'),
});

/**
 * Full analysis result including metadata.
 */
export const AnalysisResultSchema = z.object({
  approach: RemovalApproachSchema,
  pageTitle: z.string(),
  analyzedUrl: z.string(),
  analysisMethod: z.enum(['html', 'screenshot']).describe('Whether analysis used HTML or screenshot fallback'),
  formHash: z.string().optional().describe('SHA-256 hash of form structure for change detection'),
  analyzedAt: z.string().describe('ISO timestamp of when analysis was performed'),
});

// Export types inferred from schemas
export type ProfileField = z.infer<typeof ProfileFieldSchema>;
export type FieldMapping = z.infer<typeof FieldMappingSchema>;
export type SubmitAction = z.infer<typeof SubmitActionSchema>;
export type RemovalMethod = z.infer<typeof RemovalMethodSchema>;
export type RemovalApproach = z.infer<typeof RemovalApproachSchema>;
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
