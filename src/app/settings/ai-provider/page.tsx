/**
 * AI Provider Settings Page
 * Allows users to configure their preferred AI provider and API key.
 */

import { Suspense } from 'react';
import { AiProviderForm } from '@/components/settings/ai-provider-form';

export default function AiProviderSettingsPage() {
  return (
    <div className="container mx-auto max-w-2xl py-8 px-4">
      <div className="mb-8">
        <h1 className="text-2xl font-bold mb-2">AI Provider Settings</h1>
        <p className="text-muted-foreground">
          Configure your preferred AI provider for analyzing broker removal pages.
          Your API key is encrypted and stored securely.
        </p>
      </div>

      <Suspense fallback={<div className="animate-pulse h-64 bg-muted rounded-lg" />}>
        <AiProviderForm />
      </Suspense>

      <div className="mt-8 p-4 bg-muted rounded-lg">
        <h3 className="font-semibold mb-2">Provider Information</h3>
        <ul className="text-sm text-muted-foreground space-y-2">
          <li>
            <strong>Claude (Anthropic):</strong> Best for understanding complex forms.
            Get an API key at{' '}
            <a href="https://console.anthropic.com" target="_blank" rel="noopener noreferrer" className="underline">
              console.anthropic.com
            </a>
          </li>
          <li>
            <strong>GPT-4 (OpenAI):</strong> Good general-purpose analysis.
            Get an API key at{' '}
            <a href="https://platform.openai.com" target="_blank" rel="noopener noreferrer" className="underline">
              platform.openai.com
            </a>
          </li>
          <li>
            <strong>Gemini (Google):</strong> Cost-effective option.
            Get an API key at{' '}
            <a href="https://aistudio.google.com" target="_blank" rel="noopener noreferrer" className="underline">
              aistudio.google.com
            </a>
          </li>
          <li>
            <strong>Ollama (Local):</strong> Privacy-focused, runs on your machine.
            Install from{' '}
            <a href="https://ollama.ai" target="_blank" rel="noopener noreferrer" className="underline">
              ollama.ai
            </a>
          </li>
        </ul>
      </div>
    </div>
  );
}
