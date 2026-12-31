// @vitest-environment jsdom
// Texts of helpers for diagnostics, services, AI models, companion and workflow copy follow the language.
import { afterEach, describe, expect, it } from 'vitest';
import { unreadableReason } from '@/components/ai-models/ModelShutdownOverview';
import { buildCompanionPayload, saveErrorMessage } from '@/components/companion/companionConfigForm';
import { formatDay } from '@/components/services/AiModelsSection';
import { categoryLabel, statusLabel } from '@/lib/diagnostics/format';
import { buildShareReport } from '@/lib/diagnostics/shareReport';
import type { DiagnosticReport } from '@/lib/types';
import { setLocale } from '.';

afterEach(() => setLocale('de'));

const report: DiagnosticReport = {
  instanceId: 'demo', generatedAt: '2026-11-04T10:00:00Z', durationMs: 1, overallStatus: 'WARN', conclusions: [],
  checks: [{
    id: 'n8n.health', category: 'N8N', status: 'OK', title: 'Health', summary: 'Contact admin@example.com',
    hint: null, details: { httpStatus: 200 }, durationMs: 1,
  }],
};

const helpers = () => ({
  status: statusLabel('FAIL'),
  category: categoryLabel('CONNECTIVITY'),
  urlHint: buildCompanionPayload({ baseUrl: 'no-scheme', apiKey: '', apiKeyChanged: false }),
  saveError: saveErrorMessage(new Error('boom')),
  unreadable: unreadableReason('OFFLINE'),
  day: formatDay('2026-11-04'),
});

describe('texts from helpers', () => {
  it('come in German and English and change with the language', () => {
    const german = {
      status: 'Fehler', category: 'Verbindung',
      urlHint: { hint: 'Die Companion-URL muss mit http:// oder https:// beginnen.' },
      saveError: 'Fehler beim Speichern der Konfiguration', unreadable: 'Nicht erreichbar', day: '04.11.2026',
    };
    expect(helpers()).toEqual(german);
    setLocale('en');
    expect(helpers()).toEqual({
      status: 'Error', category: 'Connectivity',
      urlHint: { hint: 'The Companion URL must start with http:// or https://.' },
      saveError: 'Error while saving the configuration', unreadable: 'Not reachable', day: '11/04/2026',
    });
    setLocale('de');
    expect(helpers()).toEqual(german);
  });

  it('builds the shared report in the chosen language and redacts the same values', () => {
    const german = buildShareReport(report);
    expect(german).toContain('  - Contact [entfernt]\n  - HTTP-Status: 200');
    setLocale('en');
    const english = buildShareReport(report);
    expect(english).toContain('## Diagnostic report\n\n- Overall status: Warning\n- Checked on: 11/04/2026');
    expect(english).toContain('- **OK:** Health\n  - Contact [removed]\n  - HTTP status: 200');
    expect(english.split('\n').at(-1)).toBe('Created with [Controla](https://github.com/munichdeveloper/controla), monitoring for n8n');
  });
});
