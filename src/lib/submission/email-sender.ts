/**
 * Email Sender Module
 * Sends removal request emails via Resend.
 */

import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

export interface RemovalEmailParams {
  brokerEmail: string;
  brokerName: string;
  userName: string;
  userEmail: string;
  additionalInfo?: {
    addresses?: string[];
    phoneNumbers?: string[];
  };
  documentBuffer?: Buffer;
  documentName?: string;
}

export interface EmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sends a removal request email to a data broker.
 *
 * Uses app domain for from address (noreply@removeapp.com).
 * Reply-to set to app email for tracking responses.
 */
export async function sendRemovalEmail(params: RemovalEmailParams): Promise<EmailResult> {
  const {
    brokerEmail,
    brokerName,
    userName,
    userEmail,
    additionalInfo,
    documentBuffer,
    documentName,
  } = params;

  // Build HTML body
  const htmlBody = buildEmailHtml({
    userName,
    userEmail,
    brokerName,
    additionalInfo,
  });

  // Build plain text body
  const textBody = buildEmailText({
    userName,
    userEmail,
    brokerName,
    additionalInfo,
  });

  // Prepare attachments if provided
  const attachments = documentBuffer
    ? [{
        filename: documentName || 'identity_document.pdf',
        content: documentBuffer,
      }]
    : undefined;

  try {
    const { data, error } = await resend.emails.send({
      from: 'Remove Me <noreply@removeapp.com>',  // Configure domain in Resend
      to: [brokerEmail],
      replyTo: ['tracking@removeapp.com'],  // App email for response tracking
      subject: `Data Removal Request - ${userName}`,
      html: htmlBody,
      text: textBody,
      attachments,
    });

    if (error) {
      return {
        success: false,
        error: error.message,
      };
    }

    return {
      success: true,
      messageId: data?.id,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error sending email',
    };
  }
}

interface EmailTemplateParams {
  userName: string;
  userEmail: string;
  brokerName: string;
  additionalInfo?: {
    addresses?: string[];
    phoneNumbers?: string[];
  };
}

function buildEmailHtml(params: EmailTemplateParams): string {
  const { userName, userEmail, brokerName, additionalInfo } = params;

  let additionalInfoHtml = '';
  if (additionalInfo?.addresses?.length) {
    additionalInfoHtml += `
      <p><strong>Addresses to remove:</strong></p>
      <ul>
        ${additionalInfo.addresses.map(addr => `<li>${addr}</li>`).join('')}
      </ul>
    `;
  }
  if (additionalInfo?.phoneNumbers?.length) {
    additionalInfoHtml += `
      <p><strong>Phone numbers to remove:</strong></p>
      <ul>
        ${additionalInfo.phoneNumbers.map(phone => `<li>${phone}</li>`).join('')}
      </ul>
    `;
  }

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { border-bottom: 2px solid #0066cc; padding-bottom: 10px; margin-bottom: 20px; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #666; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h2>Data Removal Request</h2>
    </div>

    <p>To Whom It May Concern at ${brokerName},</p>

    <p>I am writing to formally request the removal of my personal information from your database(s) pursuant to applicable privacy laws including but not limited to the California Consumer Privacy Act (CCPA), Virginia Consumer Data Protection Act (VCDPA), and similar state and federal regulations.</p>

    <p><strong>Requestor Information:</strong></p>
    <ul>
      <li><strong>Name:</strong> ${userName}</li>
      <li><strong>Email:</strong> ${userEmail}</li>
    </ul>

    ${additionalInfoHtml}

    <p>I request that you:</p>
    <ol>
      <li>Delete all personal information you have collected about me</li>
      <li>Confirm the deletion within 30 days as required by law</li>
      <li>Ensure my information is not sold or shared with third parties going forward</li>
    </ol>

    <p>Please confirm receipt of this request and provide a timeline for completion.</p>

    <p>Sincerely,<br>${userName}</p>

    <div class="footer">
      <p>This email was sent on behalf of ${userName} using an automated privacy protection service. Please direct all responses to this email address.</p>
    </div>
  </div>
</body>
</html>
  `.trim();
}

function buildEmailText(params: EmailTemplateParams): string {
  const { userName, userEmail, brokerName, additionalInfo } = params;

  let additionalInfoText = '';
  if (additionalInfo?.addresses?.length) {
    additionalInfoText += '\nAddresses to remove:\n';
    additionalInfoText += additionalInfo.addresses.map(addr => `- ${addr}`).join('\n');
    additionalInfoText += '\n';
  }
  if (additionalInfo?.phoneNumbers?.length) {
    additionalInfoText += '\nPhone numbers to remove:\n';
    additionalInfoText += additionalInfo.phoneNumbers.map(phone => `- ${phone}`).join('\n');
    additionalInfoText += '\n';
  }

  return `
DATA REMOVAL REQUEST

To Whom It May Concern at ${brokerName},

I am writing to formally request the removal of my personal information from your database(s) pursuant to applicable privacy laws including but not limited to the California Consumer Privacy Act (CCPA), Virginia Consumer Data Protection Act (VCDPA), and similar state and federal regulations.

REQUESTOR INFORMATION:
- Name: ${userName}
- Email: ${userEmail}
${additionalInfoText}

I request that you:
1. Delete all personal information you have collected about me
2. Confirm the deletion within 30 days as required by law
3. Ensure my information is not sold or shared with third parties going forward

Please confirm receipt of this request and provide a timeline for completion.

Sincerely,
${userName}

---
This email was sent on behalf of ${userName} using an automated privacy protection service.
  `.trim();
}
