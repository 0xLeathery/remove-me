// Application-level submission types
// Rich types with joined data for UI and processing

export type SubmissionStatus = 'pending' | 'submitting' | 'success' | 'failed' | 'cancelled';

// Rich type with joined data for UI display
export interface Submission {
  id: string;
  approachId: string;
  brokerId: string;
  brokerName: string;
  removalMethod: 'web_form' | 'email' | 'document_upload';
  status: SubmissionStatus;
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  submittedAt: Date | null;
  nextRetryAt: Date | null;
  createdAt: Date;
}

// For real-time progress updates (SSE/WebSocket)
export interface SubmissionProgress {
  submissionId: string;
  status: SubmissionStatus;
  message?: string;
  timestamp: Date;
}

// For batch submission request
export interface BatchSubmissionRequest {
  approachIds: string[];
}

// For submission result tracking
export interface SubmissionResult {
  submissionId: string;
  success: boolean;
  error?: string;
  submittedAt?: Date;
}
