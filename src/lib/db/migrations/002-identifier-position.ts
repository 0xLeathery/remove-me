/**
 * Migration 2: identifiers keep the order the person gave them.
 *
 * A profile now holds several addresses, phone numbers, email addresses and
 * former names, saved together with one timestamp. `position` is the order
 * within a kind (0 first). Rows from before this migration (an M1 profile's
 * one contact email) get 0.
 */
export const sql = `
ALTER TABLE identifiers ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
`
