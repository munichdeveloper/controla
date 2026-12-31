import { describe, expect, it } from 'vitest';
import type { DiagnosticReport, DiagnosticResult } from '../types';
import { buildShareReport } from './shareReport';

const baseUrl = 'https://Kunde-Intern.example.com:8443/automation';
const keyLike = 'x9Qz'.repeat(8);

function check(overrides: Partial<DiagnosticResult>): DiagnosticResult {
  return {
    id: 'n8n.health', category: 'N8N', status: 'OK', title: 'n8n-Health (/healthz)',
    summary: 'n8n meldet sich gesund.', hint: null, details: {}, durationMs: 1, ...overrides,
  };
}

function report(checks: DiagnosticResult[], overrides: Partial<DiagnosticReport> = {}): DiagnosticReport {
  return {
    instanceId: 'secret-instance-id', generatedAt: '2026-11-04T10:11:12Z', durationMs: 10,
    overallStatus: 'WARN', conclusions: [], checks, ...overrides,
  };
}

/** Text of the one summary line of a community check. */
function summaryLine(summary: string, url: string | null = baseUrl) {
  return buildShareReport(report([check({ summary })]), url).split('\n').find((line) => line.startsWith('  - '))?.slice(4);
}

describe('buildShareReport', () => {
  it('writes status, date without time, and titles', () => {
    const text = buildShareReport(report([check({})], {
      conclusions: [{ id: 'c', severity: 'FAIL', title: 'Datenbank prüfen', explanation: 'geheime Erklärung', relatedCheckIds: [] }],
    }), baseUrl);
    expect(text).toContain('- Gesamtstatus: Warnung\n- Geprüft am: 04.11.2026');
    expect(text).toContain('- **Fehler:** Datenbank prüfen');
    expect(text).toContain('- **OK:** n8n-Health (/healthz)\n  - n8n meldet sich gesund.');
    expect(text).not.toMatch(/10:11|11:11|geheime|secret-instance-id/);
  });

  it('contains no confidential values from summary and details', () => {
    const confidential = [
      'kunde-intern.example.com', '8443', '10.20.30.40', '2001:db8::17', 'fe80::1', 'admin@firma.de',
      'Acme Geheim GmbH', 'Rechnungen Müller versenden', keyLike, 'other.host.internal', 'db:5432',
    ];
    const summary = 'Fehler bei KUNDE-INTERN.EXAMPLE.COM, kunde-intern.example.com:8443, Port 8443, '
      + 'https://kunde-intern.example.com:8443/automation, 10.20.30.40:5678, [2001:db8::17]:443, fe80::1, '
      + `admin@firma.de, Acme Geheim GmbH, Rechnungen Müller versenden, Key ${keyLike}, other.host.internal, db:5432.`;
    const text = buildShareReport(report([
      check({
        id: 'n8n.tls', title: 'TLS-Zertifikat', summary,
        details: { host: 'kunde-intern.example.com', port: 8443, subject: 'CN=kunde-intern.example.com,O=Acme Geheim GmbH' },
      }),
      check({
        id: 'n8n.execution-errors', summary,
        details: { topWorkflows: [{ workflow: 'Rechnungen Müller versenden', count: 2 }], addresses: ['10.20.30.40'], token: keyLike },
      }),
    ]), baseUrl);
    for (const value of confidential) expect(text.toLowerCase()).not.toContain(value.toLowerCase());
    expect(text).toContain('[entfernt]');
  });

  it.each([null, baseUrl])('redacts by pattern without details (base URL %s)', (url) => {
    const line = summaryLine(`Ziel 192.168.1.9, ::1, x@localhost, http://n8n:5678/a, foo.example.org/hook, /webhook/${keyLike}`, url);
    expect(line).toBe('Ziel [entfernt], [entfernt], [entfernt], [entfernt], [entfernt], /webhook/[entfernt]');
  });

  it('keeps paths, times and the name n8n readable', () => {
    const summary = 'n8n: /healthz/readiness antwortet um 10:00:00 mit HTTP 503, N8N_PUBLIC_API_DISABLED, Reverse-Proxy-Konfiguration.';
    expect(summaryLine(summary, 'http://n8n:5678')?.replace(/\\/g, '')).toBe(summary);
  });

  it('shows unknown checks with title and status only', () => {
    const text = buildShareReport(report([check({
      id: 'companion.logs', status: 'FAIL', title: 'Container-Logs', summary: 'vertraulich-summary',
      hint: 'vertraulich-hint', details: { line: 'vertraulich-detail', count: 4 },
    })]), baseUrl);
    expect(text).toContain('### Prüfungen\n\n- **Fehler:** Container-Logs\n\nErstellt mit');
    expect(text).not.toMatch(/vertraulich|Anzahl/);
  });

  it('shows the listed numbers of community checks, but never text in these fields', () => {
    const numbers = buildShareReport(report([check({ details: { httpStatus: 200, latencyMs: 12, daysLeft: 3, count: 0 } })]));
    expect(numbers).toContain('  - HTTP-Status: 200, Antwortzeit (ms): 12, Restlaufzeit (Tage): 3, Anzahl: 0');
    const texts = buildShareReport(report([check({
      details: { httpStatus: 'leak-a', latencyMs: 'leak-b', daysLeft: 'leak-c', count: 'leak-d', other: 7 },
    })]));
    expect(texts).not.toMatch(/leak|HTTP-Status|Anzahl/);
  });

  it('keeps the Markdown structure for special characters, line breaks and mentions', () => {
    const nasty = '- a\n# b\r\n**c** `d` <img> @team [x](y) | e';
    const conclusions = [{ id: 'c', severity: 'WARN' as const, title: nasty, explanation: '', relatedCheckIds: [] }];
    const plain = buildShareReport(report([check({})], { conclusions: [{ ...conclusions[0], title: 'x' }] }));
    const text = buildShareReport(report([check({ title: nasty, summary: nasty })], { conclusions }));
    expect(text.split('\n')).toHaveLength(plain.split('\n').length);
    expect(text).toContain('  - \\- a \\# b \\*\\*c\\*\\* \\`d\\` \\<img\\> @\u200Bteam \\[x\\](y) \\| e');
    expect(text).not.toContain('@team');
    expect(summaryLine('host.example.com: Fehler')).toBe('[entfernt]\\: Fehler');
  });

  it('ends with the source line', () => {
    const last = buildShareReport(report([])).split('\n').at(-1);
    expect(last).toBe('Erstellt mit [Controla](https://github.com/munichdeveloper/controla), Monitoring für n8n');
  });
});
