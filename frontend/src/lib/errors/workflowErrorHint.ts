import { messagesFor } from '@/lib/i18n';
import { errors } from '@/lib/i18n/messages/errors';

/** Keys match the categorisation planned for the Premium backend. */
export type WorkflowErrorCategory = 'OTHER' | 'CREDENTIALS' | 'API_UNREACHABLE';

export interface WorkflowErrorHint {
  category: WorkflowErrorCategory;
  hint: string;
}

interface Rule {
  category: WorkflowErrorCategory;
  hintKey: keyof typeof errors.de;
  texts: string[];
  codes?: string[];
  statuses: number[];
}

// Fixed rules for common n8n error messages; the first matching rule wins.
const RULES: Rule[] = [
  {
    category: 'OTHER',
    hintKey: 'notFound',
    texts: ['The resource you are requesting could not be found'],
    statuses: [404],
  },
  {
    category: 'CREDENTIALS',
    hintKey: 'accessDenied',
    texts: ['Authorization failed - please check your credentials', 'Forbidden - perhaps check your credentials?'],
    statuses: [401, 403],
  },
  {
    category: 'API_UNREACHABLE',
    hintKey: 'timeout',
    texts: ['Gateway timed out', 'The connection timed out'],
    codes: ['ETIMEDOUT', 'ESOCKETTIMEDOUT'],
    statuses: [408, 504],
  },
  {
    category: 'API_UNREACHABLE',
    hintKey: 'rateLimited',
    texts: ['The service is receiving too many requests from you'],
    statuses: [429],
  },
  {
    category: 'API_UNREACHABLE',
    hintKey: 'unreachable',
    texts: [
      'The service refused the connection',
      'The connection cannot be established',
      'The connection to the server was closed unexpectedly',
      'The host is unreachable',
      'The DNS server returned an error',
      'Bad gateway',
      'Service unavailable',
    ],
    codes: ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EHOSTUNREACH', 'EAI_AGAIN'],
    statuses: [502, 503],
  },
];

/** Explanation in the current language for a common n8n error message, or null when unknown. */
export function workflowErrorHint(message: string | null | undefined): WorkflowErrorHint | null {
  if (!message) return null;
  const text = message.toLowerCase();
  // Only "status N" and "status code N" count, never any other number in the text.
  const statuses = Array.from(text.matchAll(/\bstatus(?: code)? (\d{3})\b/g), (match) => Number(match[1]));
  const rule = RULES.find(
    (r) =>
      r.texts.some((t) => text.includes(t.toLowerCase())) ||
      r.codes?.some((code) => new RegExp(`\\b${code}\\b`, 'i').test(text)) ||
      r.statuses.some((status) => statuses.includes(status)),
  );
  return rule ? { category: rule.category, hint: messagesFor(errors)[rule.hintKey] } : null;
}
