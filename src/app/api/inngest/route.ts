import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { batchSubmissions } from "@/inngest/functions/batch-submissions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    batchSubmissions,
  ],
});
