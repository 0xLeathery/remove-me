'use client';

/**
 * AI Provider Configuration Form
 * Allows users to select provider, enter API key, and configure options.
 */

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import type { AiProvider, AiSettings } from '@/lib/ai/types';

const formSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'google', 'ollama']),
  apiKey: z.string().optional(),
  ollamaBaseUrl: z.string().url().optional().or(z.literal('')),
  modelOverride: z.string().optional(),
});

type FormData = z.infer<typeof formSchema>;

const PROVIDER_LABELS: Record<AiProvider, string> = {
  anthropic: 'Claude (Anthropic)',
  openai: 'GPT-4 (OpenAI)',
  google: 'Gemini (Google)',
  ollama: 'Ollama (Local)',
};

export function AiProviderForm() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentSettings, setCurrentSettings] = useState<AiSettings | null>(null);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      provider: 'anthropic',
      apiKey: '',
      ollamaBaseUrl: 'http://localhost:11434',
      modelOverride: '',
    },
  });

  const selectedProvider = form.watch('provider');

  // Load current settings on mount
  useEffect(() => {
    async function loadSettings() {
      try {
        const response = await fetch('/api/settings/ai-provider');
        if (!response.ok) throw new Error('Failed to load settings');

        const data = await response.json();
        if (data.settings) {
          setCurrentSettings(data.settings);
          form.reset({
            provider: data.settings.provider,
            apiKey: '', // Don't populate - user must re-enter to change
            ollamaBaseUrl: data.settings.ollamaBaseUrl || 'http://localhost:11434',
            modelOverride: data.settings.modelOverride || '',
          });
        }
      } catch (error) {
        console.error('Failed to load AI settings:', error);
      } finally {
        setLoading(false);
      }
    }

    loadSettings();
  }, [form]);

  async function onSubmit(data: FormData) {
    // Validate: API key required for new non-Ollama setups (when no key exists)
    if (data.provider !== 'ollama' && !currentSettings?.hasApiKey && !data.apiKey) {
      toast.error('API key is required for this provider');
      return;
    }

    setSaving(true);

    try {
      const response = await fetch('/api/settings/ai-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: data.provider,
          apiKey: data.apiKey || undefined,
          ollamaBaseUrl: data.provider === 'ollama' ? data.ollamaBaseUrl : undefined,
          modelOverride: data.modelOverride || undefined,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to save settings');
      }

      toast.success('AI provider settings saved');

      // Update current settings display
      setCurrentSettings({
        ...currentSettings,
        provider: data.provider,
        hasApiKey: data.provider !== 'ollama' && (!!data.apiKey || currentSettings?.hasApiKey || false),
        ollamaBaseUrl: data.ollamaBaseUrl || null,
        modelOverride: data.modelOverride || null,
      } as AiSettings);

      // Clear API key field after save
      form.setValue('apiKey', '');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="animate-pulse h-64 bg-muted rounded-lg" />;
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
      {/* Current Configuration Display */}
      {currentSettings && (
        <div className="p-4 border rounded-lg bg-card">
          <h3 className="font-semibold mb-2">Current Configuration</h3>
          <p className="text-sm text-muted-foreground">
            Provider: <span className="font-medium">{PROVIDER_LABELS[currentSettings.provider]}</span>
          </p>
          {currentSettings.provider !== 'ollama' && (
            <p className="text-sm text-muted-foreground">
              API Key: <span className="font-medium">{currentSettings.hasApiKey ? 'Configured' : 'Not set'}</span>
            </p>
          )}
          {currentSettings.modelOverride && (
            <p className="text-sm text-muted-foreground">
              Model: <span className="font-medium">{currentSettings.modelOverride}</span>
            </p>
          )}
        </div>
      )}

      {/* Provider Selection */}
      <div className="space-y-2">
        <Label htmlFor="provider">AI Provider</Label>
        <Select
          value={form.watch('provider')}
          onValueChange={(value) => form.setValue('provider', value as AiProvider)}
        >
          <SelectTrigger id="provider">
            <SelectValue placeholder="Select provider" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="anthropic">{PROVIDER_LABELS.anthropic}</SelectItem>
            <SelectItem value="openai">{PROVIDER_LABELS.openai}</SelectItem>
            <SelectItem value="google">{PROVIDER_LABELS.google}</SelectItem>
            <SelectItem value="ollama">{PROVIDER_LABELS.ollama}</SelectItem>
          </SelectContent>
        </Select>
        {form.formState.errors.provider && (
          <p className="text-sm text-destructive">{form.formState.errors.provider.message}</p>
        )}
      </div>

      {/* API Key (for non-Ollama providers) */}
      {selectedProvider !== 'ollama' && (
        <div className="space-y-2">
          <Label htmlFor="apiKey">API Key</Label>
          <Input
            id="apiKey"
            type="password"
            placeholder={currentSettings?.hasApiKey ? '****************' : 'Enter API key'}
            {...form.register('apiKey')}
          />
          <p className="text-xs text-muted-foreground">
            {currentSettings?.hasApiKey
              ? 'Leave blank to keep current key, or enter a new key to replace it.'
              : 'Your API key will be encrypted before storage.'}
          </p>
          {form.formState.errors.apiKey && (
            <p className="text-sm text-destructive">{form.formState.errors.apiKey.message}</p>
          )}
        </div>
      )}

      {/* Ollama Base URL */}
      {selectedProvider === 'ollama' && (
        <div className="space-y-2">
          <Label htmlFor="ollamaBaseUrl">Ollama Server URL</Label>
          <Input
            id="ollamaBaseUrl"
            type="url"
            placeholder="http://localhost:11434"
            {...form.register('ollamaBaseUrl')}
          />
          <p className="text-xs text-muted-foreground">
            The URL where your Ollama server is running. Default is localhost.
          </p>
          {form.formState.errors.ollamaBaseUrl && (
            <p className="text-sm text-destructive">{form.formState.errors.ollamaBaseUrl.message}</p>
          )}
        </div>
      )}

      {/* Model Override (Advanced) */}
      <div className="space-y-2">
        <Label htmlFor="modelOverride">Custom Model (Optional)</Label>
        <Input
          id="modelOverride"
          placeholder="Leave blank for default model"
          {...form.register('modelOverride')}
        />
        <p className="text-xs text-muted-foreground">
          Override the default model. Leave blank to use the recommended model for your provider.
        </p>
      </div>

      {/* Submit Button */}
      <Button type="submit" disabled={saving} className="w-full">
        {saving ? 'Saving...' : 'Save Settings'}
      </Button>
    </form>
  );
}
