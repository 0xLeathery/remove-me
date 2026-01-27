/**
 * Document upload module - encrypts files client-side before uploading to Supabase Storage.
 * Documents are encrypted using the user's derived key and stored with encrypted filenames.
 */

import { encrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import { createClient } from '@/lib/supabase/client'

/** Maximum file size in bytes (10MB) */
const MAX_FILE_SIZE = 10 * 1024 * 1024

/** Allowed MIME types */
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
]

/** Allowed file extensions */
const ALLOWED_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg']

export type DocumentFileType = 'drivers_license' | 'passport' | 'utility_bill' | 'other'

interface UploadResult {
  success: boolean
  documentId?: string
  error?: string
}

/**
 * Validates a file before upload.
 */
function validateFile(file: File): { valid: boolean; error?: string } {
  // Check file size
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: 'File size exceeds 10MB limit' }
  }

  // Check MIME type
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    return { valid: false, error: 'Invalid file type. Allowed: PDF, PNG, JPG' }
  }

  // Check file extension
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (!extension || !ALLOWED_EXTENSIONS.includes(extension)) {
    return { valid: false, error: 'Invalid file extension. Allowed: pdf, png, jpg, jpeg' }
  }

  return { valid: true }
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
  return deriveKey(userId, saltBytes)
}

/**
 * Encrypts a file buffer using AES-256-GCM.
 * Returns the IV prepended to the ciphertext as a single ArrayBuffer.
 */
async function encryptFile(
  fileBuffer: ArrayBuffer,
  key: CryptoKey
): Promise<{ encryptedData: ArrayBuffer; iv: Uint8Array }> {
  // Generate a random 12-byte IV (96-bit for AES-GCM)
  const iv = crypto.getRandomValues(new Uint8Array(12))

  // Encrypt the file
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    fileBuffer
  )

  // Combine IV + ciphertext for storage
  const combined = new ArrayBuffer(iv.length + encryptedBuffer.byteLength)
  const combinedView = new Uint8Array(combined)
  combinedView.set(iv)
  combinedView.set(new Uint8Array(encryptedBuffer), iv.length)

  return { encryptedData: combined, iv }
}

/**
 * Uploads an encrypted document to Supabase Storage.
 *
 * This function:
 * 1. Validates the file (size, type)
 * 2. Reads the file as ArrayBuffer
 * 3. Gets the user's encryption key
 * 4. Encrypts the file content
 * 5. Uploads encrypted blob to Supabase Storage
 * 6. Inserts document metadata row
 *
 * @param file - The file to upload
 * @param fileType - The document type (drivers_license, passport, etc.)
 * @returns Upload result with document ID or error
 */
export async function uploadDocument(
  file: File,
  fileType: DocumentFileType
): Promise<UploadResult> {
  const supabase = createClient()

  try {
    // Validate file
    const validation = validateFile(file)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Read file as ArrayBuffer
    const fileBuffer = await file.arrayBuffer()

    // Encrypt the file
    const { encryptedData, iv } = await encryptFile(fileBuffer, key)

    // Encrypt the filename for storage in metadata
    const encryptedFilename = await encrypt(file.name, key)

    // Generate a unique file path
    const fileId = crypto.randomUUID()
    const storagePath = `${user.id}/${fileId}.encrypted`

    // Upload encrypted blob to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from('documents')
      .upload(storagePath, encryptedData, {
        contentType: 'application/octet-stream',
        cacheControl: '3600',
        upsert: false,
      })

    if (uploadError) {
      console.error('Storage upload error:', uploadError)
      return { success: false, error: 'Failed to upload file to storage' }
    }

    // Convert IV to base64 for database storage
    const ivBase64 = btoa(String.fromCharCode(...iv))

    // Insert document metadata row
    const { data: document, error: insertError } = await supabase
      .from('documents')
      .insert({
        profile_id: user.id,
        storage_path: storagePath,
        file_type: fileType,
        original_filename: encryptedFilename.ciphertext,
        iv: ivBase64,
      })
      .select('id')
      .single()

    if (insertError) {
      console.error('Document insert error:', insertError)
      // Try to clean up the uploaded file
      await supabase.storage.from('documents').remove([storagePath])
      return { success: false, error: 'Failed to save document metadata' }
    }

    return { success: true, documentId: document.id }
  } catch (error) {
    console.error('Upload document error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}

/**
 * Deletes a document from storage and database.
 */
export async function deleteDocument(documentId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get document info to verify ownership and get storage path
    const { data: document, error: fetchError } = await supabase
      .from('documents')
      .select('storage_path, profile_id')
      .eq('id', documentId)
      .single()

    if (fetchError || !document) {
      return { success: false, error: 'Document not found' }
    }

    // Verify ownership
    if (document.profile_id !== user.id) {
      return { success: false, error: 'Not authorized to delete this document' }
    }

    // Delete from storage
    const { error: storageError } = await supabase.storage
      .from('documents')
      .remove([document.storage_path])

    if (storageError) {
      console.error('Storage delete error:', storageError)
      // Continue to delete metadata even if storage fails
    }

    // Delete from database
    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', documentId)

    if (deleteError) {
      console.error('Document delete error:', deleteError)
      return { success: false, error: 'Failed to delete document' }
    }

    return { success: true }
  } catch (error) {
    console.error('Delete document error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}
