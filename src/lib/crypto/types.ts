/**
 * Represents encrypted data with associated initialization vector.
 * Both ciphertext and IV are stored as base64 strings for JSON serialization.
 */
export interface EncryptedData {
  /** Base64-encoded ciphertext */
  ciphertext: string
  /** Base64-encoded initialization vector (12 bytes for AES-GCM) */
  iv: string
}
