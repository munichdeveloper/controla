import { messagesFor, type Translation } from '../i18n';
import { formatDay } from '../i18n/format';
import { diagnostics, shareReport } from '../i18n/messages/diagnostics';
import type { DiagnosticReport, DiagnosticResult, DiagnosticStatus } from '../types';

/**
 * Markdown summary of a diagnostic report that is safe to post in a public
 * forum or ticket. Only explicitly listed fields are written (allow list);
 * every text taken from the report is redacted and Markdown-escaped on top.
 */

const COMMUNITY_CHECKS = new Set([
  'n8n.reachability',
  'n8n.tls',
  'n8n.health',
  'n8n.readiness',
  'n8n.api-auth',
  'n8n.execution-errors',
]);

type Texts = Translation<{ httpStatus: string; latency: string; daysLeft: string; count: string }>;

const NUMBER_DETAILS: ReadonlyArray<readonly [key: string, label: keyof Texts]> = [
  ['httpStatus', 'httpStatus'],
  ['latencyMs', 'latency'],
  ['daysLeft', 'daysLeft'],
  ['count', 'count'],
];

type Range = [start: number, end: number];

interface Secrets {
  patterns: RegExp[];
}

const collapse = (text: string) => String(text ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bounded = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])${source}(?![\\p{L}\\p{N}])`, 'giu');

function detailStrings(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') found.push(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => detailStrings(v, found));
  return found;
}

/** Host names as written and as normalised by the URL parser, plus an explicit port. */
function parseAddress(address: string) {
  const hosts = new Set<string>();
  let port = '';
  const written = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/?#]*@)?(\[[^\]]*\]|[^:/?#]+)(?::(\d+))?/i.exec(address);
  if (written) {
    hosts.add(written[1]);
    port = written[2] ?? '';
  }
  try {
    hosts.add(new URL(address).hostname);
  } catch {
    // Not a parseable URL: the host as written is enough.
  }
  return { hosts: [...hosts].map((h) => h.replace(/^\[|\]$/g, '')).filter(Boolean), port };
}

/** Values known to be confidential: the instance address and every text in any check's details. */
function collectSecrets(report: DiagnosticReport, baseUrl: string | null | undefined): Secrets {
  const patterns: RegExp[] = [];
  const ports = new Set<string>();

  const addValue = (raw: string) => {
    const value = collapse(raw);
    // "n8n" is the product name and stays readable; very short values would mangle the text.
    if (value.length >= 3 && value.toLowerCase() !== 'n8n') patterns.push(bounded(escapeRegExp(value)));
  };

  const address = collapse(baseUrl ?? '');
  if (address) {
    addValue(address.replace(/\/+$/, ''));
    const { hosts, port } = parseAddress(address);
    for (const host of hosts) {
      // A Docker host called "n8n" is only removed together with a port.
      const suffix = host.toLowerCase() === 'n8n' ? '\\]?:\\d+' : '\\]?(?::\\d+)?';
      patterns.push(bounded(`\\[?${escapeRegExp(host)}${suffix}`));
    }
    if (port) ports.add(port);
  }

  for (const check of report.checks) {
    for (const text of detailStrings(check.details)) {
      addValue(text);
      // Certificate names: "CN=host,O=Company" also hides "host" and "Company" on their own.
      if (/^[A-Z]+=/.test(text)) {
        text.split(/(?<!\\),/).forEach((part) => addValue(part.slice(part.indexOf('=') + 1).replace(/\\/g, '')));
      }
    }
    const port = check.details?.port;
    if (typeof port === 'number') ports.add(String(port));
  }

  for (const port of ports) {
    if (port !== '80' && port !== '443') patterns.push(new RegExp(`(?<![\\d.])${Number(port)}(?!\\d|\\.\\d| ?ms)`, 'g'));
  }
  return { patterns };
}

const GENERIC_PATTERNS: RegExp[] = [
  // URLs of any scheme
  /[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]*[^\s'"<>.,;:!?)\]]/giu,
  // e-mail addresses
  /[^\s@<>()'",;:[\]]+@\[?[^\s@<>()'",;[\]]*[\p{L}\p{N}\]]/gu,
  // IPv4, optionally with port
  /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?!\d|\.\d)/g,
  // host names with a top level domain, optionally with port and path
  /(?<![\p{L}\p{N}_-])(?:[\p{L}\p{N}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}_])?\.)+(?:xn--[a-z0-9-]+|\p{L}{2,})(?::\d+)?(?:\/[^\s'"<>()]*[^\s'"<>().,;:!?])?/giu,
  // single-label hosts with port, e.g. "localhost:5678"
  /(?<![\p{L}\p{N}_.-])(?:localhost(?::\d+)?|[a-z][a-z0-9_-]*:\d{2,5})(?![\p{L}\p{N}])/giu,
];

/** IPv6 (and MAC) addresses; times such as "10:00:00" are not matched. */
function ipv6Ranges(text: string): Range[] {
  const candidates = /\[?(?:[0-9a-f]{0,4}:){2,}[0-9a-f:.]*(?:%[\w-]+)?(?:\](?::\d+)?)?/giu;
  return [...text.matchAll(candidates)]
    .filter((m) => m[0].includes('::') || m[0].split(':').length > 5)
    .map((m) => [m.index, m.index + m[0].replace(/\.+$/, '').length]);
}

const READABLE_PART = /^(?:\p{Lu}?\p{Ll}*|\p{Lu}+|n8n|N8N|v?\d{1,4})$/u;
const looksRandom = (token: string) =>
  token.length >= 20 && !token.replace(/=+$/, '').split(/[-_/]/).every((part) => READABLE_PART.test(part));

/** Long key-like strings. Paths are judged per segment so that "/healthz/readiness" stays readable. */
function randomRanges(text: string): Range[] {
  const ranges: Range[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}_+=/-]{20,}/gu)) {
    const parts = match[0].startsWith('/') ? match[0].split('/') : [match[0]];
    let start = match.index;
    for (const part of parts) {
      if (looksRandom(part)) ranges.push([start, start + part.length]);
      start += part.length + 1;
    }
  }
  return ranges;
}

const escapeMarkdown = (text: string) =>
  text
    .replace(/[\\`*_[\]<>#|~&]/g, '\\$&')
    // A zero-width space keeps forums and trackers from turning "@name" into a mention.
    .replace(/@/g, '@\u200B');

/** Redacts and escapes one text of the report; the result is a single line. */
function safeText(raw: string, secrets: Secrets): string {
  const text = collapse(raw);
  // All rules look at the original text, so one replacement cannot hide a match from another.
  const ranges: Range[] = [...ipv6Ranges(text), ...randomRanges(text)];
  for (const pattern of [...secrets.patterns, ...GENERIC_PATTERNS]) {
    for (const match of text.matchAll(pattern)) ranges.push([match.index, match.index + match[0].length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const merged: Range[] = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  let result = '';
  let position = 0;
  for (const [start, end] of merged) {
    result += escapeMarkdown(text.slice(position, start)) + messagesFor(shareReport).removed;
    // The replacement followed by "(" or ":" would be read as a link.
    if (/^[(:]/.test(text.slice(end))) result += '\\';
    position = end;
  }
  result += escapeMarkdown(text.slice(position));
  // A text at the start of a line must not open a nested list or heading.
  return result.replace(/^([-+=])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');
}

function statusLabel(status: DiagnosticStatus): string {
  const label = messagesFor(diagnostics).status(status);
  // The lookup returns the code itself for a status it does not know; OK is its own label.
  return label === status && status !== 'OK' ? messagesFor(shareReport).unknownStatus : label;
}

function checkLines(check: DiagnosticResult, secrets: Secrets): string[] {
  const status = check.incomplete ? messagesFor(diagnostics).incomplete : statusLabel(check.status);
  const lines = [`- **${status}:** ${safeText(check.title, secrets)}`];
  if (!COMMUNITY_CHECKS.has(check.id)) return lines;

  const summary = safeText(check.summary, secrets);
  if (summary) lines.push(`  - ${summary}`);
  const numbers = NUMBER_DETAILS.flatMap(([key, label]) => {
    const value = check.details?.[key];
    return typeof value === 'number' && Number.isFinite(value) ? [`${messagesFor(shareReport)[label]}: ${value}`] : [];
  });
  if (numbers.length > 0) lines.push(`  - ${numbers.join(', ')}`);
  return lines;
}

export function buildShareReport(report: DiagnosticReport, baseUrl?: string | null): string {
  const secrets = collectSecrets(report, baseUrl);
  const t = messagesFor(shareReport);
  const lines = [t.heading, '', t.overallStatus(statusLabel(report.overallStatus))];

  const checkedAt = new Date(report.generatedAt);
  if (!Number.isNaN(checkedAt.getTime())) {
    lines.push(t.checkedOn(formatDay(checkedAt)));
  }

  if (report.conclusions.length > 0) {
    lines.push('', t.conclusions, '');
    for (const conclusion of report.conclusions) {
      lines.push(`- **${statusLabel(conclusion.severity)}:** ${safeText(conclusion.title, secrets)}`);
    }
  }

  if (report.checks.length > 0) {
    lines.push('', t.checks, '');
    for (const check of report.checks) lines.push(...checkLines(check, secrets));
  }

  lines.push('', t.source);
  return lines.join('\n');
}
