import { Inngest } from "inngest";

// Create Inngest client
export const inngest = new Inngest({
  id: "remove-me-app",
});

// Event types for type-safe event sending
export type SubmissionEvents = {
  // Trigger batch submission of approved approaches
  "submission/batch.started": {
    data: {
      userId: string;
      approachIds: string[];
    };
  };
  // Individual submission request (sent by batch handler)
  "submission/single.requested": {
    data: {
      userId: string;
      submissionId: string;
      approachId: string;
      brokerId: string;
      method: "web_form" | "email" | "document_upload";
    };
  };
  // Submission completed (for logging/notifications)
  "submission/single.completed": {
    data: {
      submissionId: string;
      status: "success" | "failed";
      error?: string;
    };
  };
  // Retry a failed submission
  "submission/retry.requested": {
    data: {
      submissionId: string;
    };
  };
};
