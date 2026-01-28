/**
 * Server-side document retrieval module.
 *
 * Downloads and decrypts documents from Supabase Storage for use in
 * Inngest functions where cookie-based auth is not available.
 *
 * Uses the admin client with service role key to bypass RLS.
 */

import { createAdminClient } from '@/lib/supabase/admin';
import { decrypt } from '@/lib/crypto/encryption';
import { deriveKey } from '@/lib/crypto/key-derivation';

/** IV length in bytes (96-bit for AES-GCM) */
const IV_LENGTH = 12;

interface DocumentResult {
  buffer: ArrayBuffer;
  filename: string;
  contentType: string;
}

interface DocumentError {
  error: string;
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  // Decode base64 salt to Uint8Array
  const saltBytes = Buffer.from(salt, 'base64');
  return deriveKey(userId, new Uint8Array(saltBytes));
}

/**
 * Decrypts an encrypted file buffer.
 * Expects the IV to be prepended to the ciphertext.
 */
async function decryptFile(
  encryptedData: ArrayBuffer,
  key: CryptoKey
): Promise<ArrayBuffer> {
  const dataView = new Uint8Array(encryptedData);

  // Extract IV from first 12 bytes
  const iv = dataView.slice(0, IV_LENGTH);

  // Extract ciphertext (everything after IV)
  const ciphertext = dataView.slice(IV_LENGTH);

  // Decrypt the file
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );

  return decryptedBuffer;
}

/**
 * Determines content type from filename extension.
 */
function getContentType(filename: string): string {
  const extension = filename.split('.').pop()?.toLowerCase();

  const contentTypes: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
  };

  return contentTypes[extension || ''] || 'application/octet-stream';
}

/**
 * Downloads and decrypts a document from Supabase Storage for server-side use.
 *
 * Unlike the client-side downloadDocument function, this:
 * 1. Uses the admin client (no cookie auth required)
 * 2. Accepts userId explicitly (no auth context in Inngest)
 * 3. Returns ArrayBuffer instead of Blob (better for uploading to brokers)
 *
 * @param documentId - The document ID to download
 * @param userId - The user who owns the document (for key derivation)
 * @returns The decrypted buffer, filename, and content type, or an error
 */
export async function downloadDocumentServer(
  documentId: string,
  userId: string
): Promise<DocumentResult | DocumentError> {
  const supabase = createAdminClient();

  try {
    // Get encryption salt from profile
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', userId)
      .single();

    if (profileError || !profile?.encryption_salt) {
      return { error: 'Profile not found or missing encryption salt' };
    }

    // Get document metadata
    const { data: document, error: fetchError } = await supabase
      .from('documents')
      .select('storage_path, original_filename, iv, profile_id')
      .eq('id', documentId)
      .single();

    if (fetchError || !document) {
      return { error: 'Document not found' };
    }

    // Verify ownership (defense in depth - caller should also verify)
    if (document.profile_id !== userId) {
      return { error: 'Not authorized to access this document' };
    }

    // Derive encryption key
    const key = await getEncryptionKey(userId, profile.encryption_salt);

    // Download encrypted file from storage
    const { data: fileData, error: downloadError } = await supabase.storage
      .from('documents')
      .download(document.storage_path);

    if (downloadError || !fileData) {
      console.error('Storage download error:', downloadError);
      return { error: 'Failed to download file from storage' };
    }

    // Convert blob to ArrayBuffer
    const encryptedBuffer = await fileData.arrayBuffer();

    // Decrypt the file
    const decryptedBuffer = await decryptFile(encryptedBuffer, key);

    // Decrypt the filename
    const filename = await decrypt(
      {
        ciphertext: document.original_filename,
        iv: document.iv,
      },
      key
    );

    // Determine content type from filename
    const contentType = getContentType(filename);

    return {
      buffer: decryptedBuffer,
      filename,
      contentType,
    };
  } catch (error) {
    console.error('Server document download error:', error);
    return {
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Downloads multiple documents for a user.
 * Useful for document_upload submissions that may require multiple files.
 *
 * @param documentIds - Array of document IDs to download
 * @param userId - The user who owns the documents
 * @returns Array of results (success or error for each document)
 */
export async function downloadDocumentsServer(
  documentIds: string[],
  userId: string
): Promise<Array<DocumentResult | DocumentError>> {
  return Promise.all(
    documentIds.map((docId) => downloadDocumentServer(docId, userId))
  );
}
