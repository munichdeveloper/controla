'use client';

import { messagesFor, useMessages } from '@/lib/i18n';
import { companion } from '@/lib/i18n/messages/companion';
import { useState, useEffect, useCallback } from 'react';
import {
  getCompanionUpdateSettings,
  updateCompanionUpdateSettings,
  startCompanionUpdate,
  scheduleCompanionUpdate,
  cancelScheduledUpdate,
  getCompanionVersions,
} from '@/lib/api';
import { CompanionUpdateSettings } from '@/lib/types';

interface UpdateActionPanelProps {
  externalId: string;
  updating: boolean;
  onUpdateStarted: () => void;
}

export function UpdateActionPanel({ externalId, updating, onUpdateStarted }: UpdateActionPanelProps) {
  const t = useMessages(companion);
  const [settings, setSettings] = useState<CompanionUpdateSettings | null>(null);
  const [versions, setVersions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Kept as a function so that the message follows a language change.
  const [error, setError] = useState<{ text: () => string } | null>(null);

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<string>('');
  const [scheduledDate, setScheduledDate] = useState<string>('');
  const [hasScheduled, setHasScheduled] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [settingsData, versionsData] = await Promise.all([
        getCompanionUpdateSettings(externalId),
        getCompanionVersions(externalId),
      ]);
      setSettings(settingsData);
      setAutoUpdateEnabled(settingsData.autoUpdateEnabled);
      setVersions(versionsData.versions);
      if (settingsData.scheduledUpdateAt) {
        setScheduledDate(settingsData.scheduledUpdateAt);
        setHasScheduled(true);
      }
    } catch (err) {
      setError({ text: () => messagesFor(companion).settingsLoadError });
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [externalId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAutoUpdateToggle = async () => {
    try {
      setSaving(true);
      setError(null);
      const newSettings = {
        autoUpdateEnabled: !autoUpdateEnabled,
        scheduledUpdateAt: settings?.scheduledUpdateAt || null,
      };
      await updateCompanionUpdateSettings(externalId, newSettings);
      setAutoUpdateEnabled(!autoUpdateEnabled);
      setSettings(newSettings);
    } catch (err) {
      setError({ text: () => messagesFor(companion).autoUpdateSaveError });
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleManualUpdate = async () => {
    try {
      setSaving(true);
      setError(null);
      await startCompanionUpdate(externalId, selectedVersion);
      onUpdateStarted();
      alert(messagesFor(companion).updateStarted);
    } catch (err: any) {
      if (err.status === 409) {
        setError({ text: () => messagesFor(companion).updateRunning });
      } else {
        setError({ text: () => messagesFor(companion).startError });
      }
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleUpdate = async () => {
    if (!scheduledDate) {
      setError({ text: () => messagesFor(companion).dateRequired });
      return;
    }
    try {
      setSaving(true);
      setError(null);
      const isoDate = new Date(scheduledDate).toISOString();
      await scheduleCompanionUpdate(externalId, isoDate);
      setHasScheduled(true);
      alert(messagesFor(companion).updateScheduled);
    } catch (err) {
      setError({ text: () => messagesFor(companion).scheduleError });
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleCancelScheduled = async () => {
    try {
      setSaving(true);
      setError(null);
      await cancelScheduledUpdate(externalId);
      setHasScheduled(false);
      setScheduledDate('');
      alert(messagesFor(companion).updateCancelled);
    } catch (err) {
      setError({ text: () => messagesFor(companion).cancelError });
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-4">{t.loadingDots}</div>;
  }

  return (
    <div className="bg-card p-6 rounded-xl border border-border">
      <h3 className="text-lg font-semibold mb-4 text-foreground">
        {t.updateSettings}
      </h3>

      {error && (
        <div className="mb-4 p-4 bg-danger/5 text-danger rounded">
          {error.text()}
        </div>
      )}

      <div className="space-y-6">
        {/* Auto-Update */}
        <div className="border-b border-border pb-6">
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="autoUpdate"
              checked={autoUpdateEnabled}
              onChange={handleAutoUpdateToggle}
              disabled={saving || updating}
              className="mt-1 w-4 h-4 text-primary rounded"
            />
            <div className="flex-1">
              <label htmlFor="autoUpdate" className="text-sm font-medium text-foreground cursor-pointer">
                {t.autoUpdate}
              </label>
              <p className="text-xs text-muted mt-1">
                {t.autoUpdateNote}
              </p>
            </div>
          </div>
        </div>

        {/* Manual Update */}
        <div className="border-b border-border pb-6">
          <h4 className="font-medium text-foreground mb-3">{t.manualUpdate}</h4>
          <div className="flex gap-3">
            <select
              value={selectedVersion}
              onChange={(e) => setSelectedVersion(e.target.value)}
              disabled={saving || updating}
              className="flex-1 px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-primary focus:border-primary"
            >
              <option value="">{t.chooseVersion}</option>
              {versions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <button
              onClick={handleManualUpdate}
              disabled={saving || updating}
              className="px-4 py-2 bg-primary text-on-primary rounded-lg hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? t.busy : t.now}
            </button>
          </div>
        </div>

        {/* Scheduled Update */}
        <div>
          <h4 className="font-medium text-foreground mb-3">{t.scheduledUpdate}</h4>
          {hasScheduled ? (
            <div className="p-4 bg-soft rounded-md mb-3">
              <p className="text-sm text-foreground">
                {t.scheduledFor} <strong>{t.dateTime(new Date(scheduledDate))}</strong>
              </p>
            </div>
          ) : null}
          <div className="flex gap-3">
            <input
              type="datetime-local"
              value={scheduledDate.split('T')[0] && scheduledDate.split('T')[1] ? scheduledDate.split('T').join('T').substring(0, 16) : ''}
              onChange={(e) => setScheduledDate(e.target.value)}
              disabled={saving || updating || hasScheduled}
              className="flex-1 px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-primary focus:border-primary"
            />
            <button
              onClick={hasScheduled ? handleCancelScheduled : handleScheduleUpdate}
              disabled={saving || updating}
              className={`px-4 py-2 rounded-lg font-medium ${
                hasScheduled
                  ? 'bg-danger text-on-primary hover:bg-danger/90'
                  : 'border border-border bg-card text-foreground hover:bg-soft'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {saving ? t.busy : hasScheduled ? t.cancelSchedule : t.schedule}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

