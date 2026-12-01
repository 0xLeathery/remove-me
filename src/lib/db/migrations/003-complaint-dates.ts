/**
 * Migration 3: the day a complaint to the organisation was sent, and the
 * day its answer is due.
 *
 * Both are calendar dates (`YYYY-MM-DD`), like `sent_at` and `due_at`, and
 * are plaintext so that lists can say "Complaint sent ..., reply due ..."
 * without opening anything. The complaint itself (who it goes to, its
 * subject and body, the person's reasons) is sealed with the request.
 * `due_at` stays the due date of the request itself.
 */
export const sql = `
ALTER TABLE requests ADD COLUMN complaint_sent_at TEXT;
ALTER TABLE requests ADD COLUMN complaint_due_at TEXT;
`
