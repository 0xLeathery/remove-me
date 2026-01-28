import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";

// Import functions as they're created (empty for now)
// import { submitWebForm } from "@/inngest/functions/submit-web-form";
// import { submitEmail } from "@/inngest/functions/submit-email";
// import { batchSubmissions } from "@/inngest/functions/batch-submissions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    // Functions will be added as they're implemented
  ],
});
