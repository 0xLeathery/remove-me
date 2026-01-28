import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { batchSubmissions } from "@/inngest/functions/batch-submissions";
import { submitWebForm } from "@/inngest/functions/submit-web-form";
import { submitEmail } from "@/inngest/functions/submit-email";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    batchSubmissions,
    submitWebForm,
    submitEmail,
  ],
});
