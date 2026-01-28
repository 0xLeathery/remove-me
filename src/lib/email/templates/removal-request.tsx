/**
 * Removal Request Email Template
 * React Email template for data broker removal requests.
 *
 * Note: This is a future enhancement. The email-sender.ts currently uses
 * inline HTML for simplicity. This template can be integrated when needed.
 */

import * as React from 'react';

export interface RemovalRequestEmailProps {
  userName: string;
  userEmail: string;
  brokerName: string;
  addresses?: string[];
  phoneNumbers?: string[];
}

export function RemovalRequestEmail({
  userName,
  userEmail,
  brokerName,
  addresses,
  phoneNumbers,
}: RemovalRequestEmailProps) {
  return (
    <div style={{ fontFamily: 'Arial, sans-serif', lineHeight: 1.6, color: '#333' }}>
      <div style={{ maxWidth: 600, margin: '0 auto', padding: 20 }}>
        <div style={{ borderBottom: '2px solid #0066cc', paddingBottom: 10, marginBottom: 20 }}>
          <h2 style={{ margin: 0 }}>Data Removal Request</h2>
        </div>

        <p>To Whom It May Concern at {brokerName},</p>

        <p>
          I am writing to formally request the removal of my personal information
          from your database(s) pursuant to applicable privacy laws including but
          not limited to the California Consumer Privacy Act (CCPA), Virginia
          Consumer Data Protection Act (VCDPA), and similar state and federal
          regulations.
        </p>

        <p><strong>Requestor Information:</strong></p>
        <ul>
          <li><strong>Name:</strong> {userName}</li>
          <li><strong>Email:</strong> {userEmail}</li>
        </ul>

        {addresses && addresses.length > 0 && (
          <>
            <p><strong>Addresses to remove:</strong></p>
            <ul>
              {addresses.map((addr, i) => (
                <li key={i}>{addr}</li>
              ))}
            </ul>
          </>
        )}

        {phoneNumbers && phoneNumbers.length > 0 && (
          <>
            <p><strong>Phone numbers to remove:</strong></p>
            <ul>
              {phoneNumbers.map((phone, i) => (
                <li key={i}>{phone}</li>
              ))}
            </ul>
          </>
        )}

        <p>I request that you:</p>
        <ol>
          <li>Delete all personal information you have collected about me</li>
          <li>Confirm the deletion within 30 days as required by law</li>
          <li>Ensure my information is not sold or shared with third parties going forward</li>
        </ol>

        <p>Please confirm receipt of this request and provide a timeline for completion.</p>

        <p>
          Sincerely,
          <br />
          {userName}
        </p>

        <div style={{ marginTop: 30, paddingTop: 20, borderTop: '1px solid #ddd', fontSize: 12, color: '#666' }}>
          <p>
            This email was sent on behalf of {userName} using an automated privacy
            protection service. Please direct all responses to this email address.
          </p>
        </div>
      </div>
    </div>
  );
}

export default RemovalRequestEmail;
