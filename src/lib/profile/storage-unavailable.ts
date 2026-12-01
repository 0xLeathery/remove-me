/**
 * Profile storage is being rebuilt on a local encrypted vault (roadmap M1).
 * Until it lands, the profile functions keep the signatures the UI uses and
 * report that nothing was stored. The original Supabase implementation is at
 * the git tag `pre-local-first`.
 */
export const STORAGE_UNAVAILABLE =
  'Saving is not available yet: local encrypted storage is still being built. Nothing you entered has been stored.'
