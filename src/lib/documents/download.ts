/**
 * Document download module - decrypts files downloaded from Supabase Storage.
 * Uses the user's derived key to decrypt files that were encrypted during upload.
 */

import { decrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import { createClient } from '@/lib/supabase/client'

/** IV length in bytes (96-bit for AES-GCM) */
const IV_LENGTH = 12

interface DownloadResult {
  blob: Blob
  filename: string
}

interface DownloadError {
  error: string
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
  return deriveKey(userId, saltBytes)
}

/**
 * Decrypts an encrypted file buffer.
 * Expects the IV to be prepended to the ciphertext.
 */
async function decryptFile(
  encryptedData: ArrayBuffer,
  key: CryptoKey
): Promise<ArrayBuffer> {
  const dataView = new Uint8Array(encryptedData)

  // Extract IV from first 12 bytes
  const iv = dataView.slice(0, IV_LENGTH)

  // Extract ciphertext (everything after IV)
  const ciphertext = dataView.slice(IV_LENGTH)

  // Decrypt the file
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  )

  return decryptedBuffer
}

/**
 * Downloads and decrypts a document from Supabase Storage.
 *
 * This function:
 * 1. Fetches document metadata from database
 * 2. Verifies ownership
 * 3. Downloads encrypted file from storage
 * 4. Decrypts the file content
 * 5. Decrypts the filename
 * 6. Returns the decrypted file as a Blob
 *
 * @param documentId - The document ID to download
 * @returns The decrypted blob and filename, or an error
 */
export async function downloadDocument(documentId: string): Promise<DownloadResult | DownloadError> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { error: 'Profile not found' }
    }

    // Get document metadata
    const { data: document, error: fetchError } = await supabase
      .from('documents')
      .select('storage_path, original_filename, iv, profile_id')
      .eq('id', documentId)
      .single()

    if (fetchError || !document) {
      return { error: 'Document not found' }
    }

    // Verify ownership
    if (document.profile_id !== user.id) {
      return { error: 'Not authorized to download this document' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Download encrypted file from storage
    const { data: fileData, error: downloadError } = await supabase.storage
      .from('documents')
      .download(document.storage_path)

    if (downloadError || !fileData) {
      console.error('Storage download error:', downloadError)
      return { error: 'Failed to download file from storage' }
    }

    // Convert blob to ArrayBuffer
    const encryptedBuffer = await fileData.arrayBuffer()

    // Decrypt the file
    const decryptedBuffer = await decryptFile(encryptedBuffer, key)

    // Decrypt the filename
    // The IV used for the filename is stored in the document record
    const filenameIv = atob(document.iv)
    const filename = await decrypt(
      {
        ciphertext: document.original_filename,
        iv: document.iv,
      },
      key
    )

    // Determine content type from filename extension
    const extension = filename.split('.').pop()?.toLowerCase()
    let contentType = 'application/octet-stream'
    if (extension === 'pdf') {
      contentType = 'application/pdf'
    } else if (extension === 'png') {
      contentType = 'image/png'
    } else if (extension === 'jpg' || extension === 'jpeg') {
      contentType = 'image/jpeg'
    }

    // Create blob from decrypted data
    const blob = new Blob([decryptedBuffer], { type: contentType })

    return { blob, filename }
  } catch (error) {
    console.error('Download document error:', error)
    return {
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}

/**
 * Lists all documents for the current user.
 * Returns decrypted filenames.
 */
export async function listDocuments(): Promise<{
  documents: Array<{
    id: string
    fileType: string
    filename: string
    uploadedAt: Date
  }>
  error?: string
}> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { documents: [], error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { documents: [], error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Fetch all documents for user
    const { data: documentRows, error: fetchError } = await supabase
      .from('documents')
      .select('id, file_type, original_filename, iv, uploaded_at')
      .eq('profile_id', user.id)
      .order('uploaded_at', { ascending: false })

    if (fetchError) {
      console.error('Documents fetch error:', fetchError)
      return { documents: [], error: 'Failed to fetch documents' }
    }

    // Decrypt filenames
    const documents = await Promise.all(
      (documentRows || []).map(async (doc) => {
        try {
          const filename = await decrypt(
            {
              ciphertext: doc.original_filename,
              iv: doc.iv,
            },
            key
          )

          return {
            id: doc.id,
            fileType: doc.file_type,
            filename,
            uploadedAt: new Date(doc.uploaded_at),
          }
        } catch (e) {
          console.error('Filename decryption error:', e)
          return {
            id: doc.id,
            fileType: doc.file_type,
            filename: 'Unknown',
            uploadedAt: new Date(doc.uploaded_at),
          }
        }
      })
    )

    return { documents }
  } catch (error) {
    console.error('List documents error:', error)
    return {
      documents: [],
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}
