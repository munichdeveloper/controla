'use client';

import { useState, useEffect, useCallback } from 'react';
import { getCompanionConfig, updateCompanionConfig, deleteCompanionConfig } from '@/lib/api';
import { CompanionConfig } from '@/lib/types';
import {
  CompanionFormState,
  EMPTY_COMPANION_FORM,
  buildCompanionPayload,
  formFromConfig,
  saveErrorMessage,
} from './companionConfigForm';

interface CompanionSettingsPanelProps {
  externalId: string;
}

export function CompanionSettingsPanel({ externalId }: CompanionSettingsPanelProps) {
  const [config, setConfig] = useState<CompanionConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [formData, setFormData] = useState<CompanionFormState>(EMPTY_COMPANION_FORM);

  const loadConfig = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await getCompanionConfig(externalId);
      setConfig(data);
      setFormData(formFromConfig(data));
    } catch (err: any) {
      if (err.status === 404) {
        // Config not found, show empty form
        setConfig(null);
      } else {
        setError('Fehler beim Laden der Konfiguration');
        console.error(err);
      }
    } finally {
      setLoading(false);
    }
  }, [externalId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setFormData((prev) => ({ ...prev, baseUrl: value }));
  };

  const handleApiKeyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData((prev) => ({
      ...prev,
      apiKey: e.target.value,
      apiKeyChanged: true,
    }));
  };

  const handleSave = async () => {
    try {
      setError(null);
      const built = buildCompanionPayload(formData);
      if ('hint' in built) {
        setError(built.hint);
        return;
      }
      setSaving(true);
      const saved = await updateCompanionConfig(externalId, built.payload);
      setConfig(saved);
      setFormData(formFromConfig(saved));
      alert('Konfiguration gespeichert');
    } catch (err: any) {
      setError(saveErrorMessage(err));
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Companion-Konfiguration wirklich löschen?')) {
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await deleteCompanionConfig(externalId);
      setConfig(null);
      setFormData(EMPTY_COMPANION_FORM);
      alert('Konfiguration gelöscht');
    } catch (err: any) {
      setError('Fehler beim Löschen der Konfiguration');
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-4">Lädt...</div>;
  }

  return (
    <div className="bg-card p-6 rounded-xl border border-border">
      <h3 className="text-lg font-semibold mb-4 text-foreground">
        Companion-Konfiguration
      </h3>

      {error && (
        <div className="mb-4 p-4 bg-danger/5 text-danger rounded">
          {error}
        </div>
      )}

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-muted mb-1">
            Companion-URL
          </label>
          <input
            type="text"
            name="baseUrl"
            value={formData.baseUrl}
            onChange={handleInputChange}
            placeholder="https://companion.example.com"
            className="w-full px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-primary focus:border-primary"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-muted mb-1">
            API-Key
          </label>
          <div className="relative">
            <input
              type={showApiKey ? 'text' : 'password'}
              value={formData.apiKey}
              onChange={handleApiKeyChange}
              placeholder={config ? '●●●●●●●●●' : 'API-Key eingeben'}
              className="w-full px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-primary focus:border-primary"
            />
            <button
              type="button"
              onClick={() => setShowApiKey(!showApiKey)}
              className="absolute right-3 top-2 text-muted hover:text-muted"
            >
              {showApiKey ? '👁️' : '👁️‍🗨️'}
            </button>
          </div>
          {config && !formData.apiKeyChanged && (
            <p className="text-xs text-muted mt-1">
              Aktueller Key: {config.apiKey}
            </p>
          )}
        </div>

        <div className="flex gap-3 pt-4">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 px-4 py-2 bg-primary text-on-primary rounded-lg hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Speichert...' : 'Speichern'}
          </button>
          {config && (
            <button
              onClick={handleDelete}
              disabled={saving}
              className="flex-1 px-4 py-2 border border-danger/40 text-danger rounded-lg hover:bg-danger/5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Löscht...' : 'Löschen'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

