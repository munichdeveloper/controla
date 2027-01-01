'use client';

import { setLocale, useLocale, useMessages, type Locale } from '@/lib/i18n';
import { shell } from '@/lib/i18n/messages/shell';

// Each language is named in itself, whatever the interface language is.
const NAMES: Record<Locale, string> = { de: 'Deutsch', en: 'English' };

// Looks like ThemeToggle: a square button with the language code. The native select lies
// invisibly on top of it and offers the full names.
export function LanguageSwitcher({ className = '' }: { className?: string }) {
  const locale = useLocale();
  const t = useMessages(shell);
  return (
    <span className={`inline-flex ${className}`}>
      <span className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border font-mono text-xs uppercase text-foreground transition-colors focus-within:ring-2 focus-within:ring-primary/40 hover:border-primary">
        <span aria-hidden="true">{locale}</span>
        <select
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
          aria-label={t.language}
          title={t.language}
          className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
        >
          {Object.entries(NAMES).map(([value, name]) => (
            <option key={value} value={value} lang={value} className="bg-card text-foreground">{name}</option>
          ))}
        </select>
      </span>
    </span>
  );
}
