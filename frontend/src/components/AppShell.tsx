'use client';

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { ThemeProvider } from '@/lib/theme/ThemeContext';
import { LicenseProvider, useLicense } from '@/lib/license/LicenseContext';
import { editionLabel, HOSTED_OFFER_NAME } from '@/lib/license/edition';
import { getVersion } from '@/lib/api';
import { Brand } from '@/components/Brand';
import { MfaSetupGate } from '@/components/auth/MfaSetupGate';
import { RoleForbiddenToast } from '@/components/RoleForbiddenToast';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { FEATURES, SYSTEM_UPDATE_CHECK, SYSTEM_VERSION } from '@/lib/license/features';
import { UpdateHint, useSystemVersion } from '@/components/UpdateHint';
import { getLocale, messagesFor, subscribeLocale, useMessages, useRevealPage } from '@/lib/i18n';
import { shell } from '@/lib/i18n/messages/shell';

const allLinks = [
  { label: 'navInstances', href: '/' },
  { label: 'navAiModels', href: '/ai-models', feature: FEATURES.ALERT_MODEL_SHUTDOWN },
  { label: 'navAlerts', href: '/settings/alerts' },
  { label: 'navSecurity', href: '/settings/security', feature: FEATURES.SESSION_REVOCATION },
  // Hosted plans without scheduled backups hide the entry; CE keeps it as upgrade teaser.
  { label: 'navBackups', href: '/settings/backups', feature: FEATURES.BACKUP_SCHEDULED },
  { label: 'navPrivacy', href: '/settings/privacy', feature: FEATURES.HISTORY_ERRORS },
] as const;

// Auth pages render their own centered layout without the app chrome,
// even when a still-valid token marks the user as signed in.
const AUTH_ROUTES = ['/login', '/forgot-password', '/reset-password', '/accept-invite', '/settings/alerts/confirm'];

export function isAuthRoute(pathname: string | null) {
  if (!pathname) return false;
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

// Queries whose answers contain texts from the backend, in the language of the request.
const LOCALIZED_QUERIES: readonly unknown[] = [
  'diagnostics', 'diagnosticSnapshot', 'companionLogs', 'serviceProbeTypes', 'instanceServices',
];

export function reloadOnLocaleChange(queryClient: QueryClient) {
  const filters = { predicate: (query: { queryKey: readonly unknown[] }) => LOCALIZED_QUERIES.includes(query.queryKey[0]) };
  let current = getLocale();
  return subscribeLocale(() => {
    if (getLocale() === current) return;
    current = getLocale();
    // Cancel first: a first load still in flight would otherwise be reused in the old language.
    void queryClient.cancelQueries(filters).then(() => queryClient.invalidateQueries(filters));
  });
}

function LocaleEffects() {
  const queryClient = useQueryClient();
  useRevealPage();
  useEffect(() => reloadOnLocaleChange(queryClient), [queryClient]);
  return null;
}

// Pages without header carry the switcher in their top corner.
function AuthPageLanguageSwitcher() {
  const pathname = usePathname();
  const { user } = useAuth();
  if (!isAuthRoute(pathname) && !user?.mfaSetupRequired) return null;
  return <LanguageSwitcher className="absolute right-4 top-4" />;
}

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  if (href === '/') return pathname === '/' || pathname.startsWith('/instances');
  return pathname.startsWith(href);
}

export function EditionChip() {
  const { license, isPremium } = useLicense();
  if (!license) return null;
  return (
    <span
      className={`whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide ${
        isPremium ? 'border-primary/30 text-primary' : 'border-border text-muted'
      }`}
    >
      {editionLabel(license, isPremium)}
    </span>
  );
}

export function visibleNavLinks(
  isFeatureEnabled: (key: string) => boolean,
  showLockedFeatures: boolean,
  texts = messagesFor(shell),
) {
  return allLinks.filter((link) => !('feature' in link) || isFeatureEnabled(link.feature)
    || (link.href === '/settings/security'
      && (isFeatureEnabled(FEATURES.TWO_FACTOR) || isFeatureEnabled(FEATURES.LOGIN_HISTORY)
        || isFeatureEnabled(FEATURES.AUDIT_LOG) || isFeatureEnabled(FEATURES.TEAM_ROLES)))
    || (showLockedFeatures && link.feature === FEATURES.BACKUP_SCHEDULED))
    .map((link) => ({ ...link, label: texts[link.label] }));
}

function Navigation() {
  const t = useMessages(shell);
  const { isAuthenticated, user, logout } = useAuth();
  const { isPremium, isFeatureEnabled, showLockedFeatures } = useLicense();
  const pathname = usePathname();
  const links = visibleNavLinks(isFeatureEnabled, showLockedFeatures, t);
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  if (!isAuthenticated || user?.mfaSetupRequired || isAuthRoute(pathname)) {
    return null;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex min-h-16 items-center justify-between gap-6 py-3">
          {/* Six links need the lg breakpoint; below it the menu button takes over. */}
          <div className="flex shrink-0 items-center gap-8">
            <Link href="/" aria-label={t.homeLabel} className="flex items-center gap-3">
              <Brand />
              {/* Hidden below xl: at 1024-1279 px the header row has no room for the badge. */}
              <span className="hidden xl:inline"><EditionChip /></span>
            </Link>
            <nav aria-label={t.mainNavigation} className="hidden items-center gap-1 lg:flex">
              {links.map((link) => {
                const active = isActive(pathname, link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
                      active ? 'bg-soft font-medium text-foreground' : 'text-muted hover:text-primary'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          {/* min-w-0 lets a long user name truncate instead of widening the page. */}
          <div className="flex min-w-0 items-center gap-3">
            {!isPremium && (
              <a
                target="_blank"
                rel="noopener noreferrer"
                href="https://www.controla.dev/pricing"
                className="hidden rounded-lg border border-primary/30 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/5 lg:inline-flex"
              >
                {t.upgrade}
              </a>
            )}
            {/* Below lg the header has no room; the switcher is in the menu there. */}
            <LanguageSwitcher className="hidden shrink-0 lg:inline-flex" />
            <ThemeToggle className="shrink-0" />
            <span className="hidden max-w-[14rem] truncate text-sm text-muted lg:inline" title={user?.username}>
              {user?.username}
            </span>
            <button
              type="button"
              onClick={logout}
              className="hidden h-10 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:border-danger hover:text-danger lg:inline-flex lg:items-center"
            >
              {t.logout}
            </button>
            <button
              type="button"
              aria-expanded={open}
              aria-controls="mobile-navigation"
              onClick={() => setOpen((value) => !value)}
              className="h-10 rounded-lg border border-border px-4 text-sm lg:hidden"
            >
              {open ? t.close : t.menu}
            </button>
          </div>
        </div>
        <div id="mobile-navigation" hidden={!open} className="pb-4 lg:hidden">
          <div className="grid gap-1">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive(pathname, link.href) ? 'page' : undefined}
                className="rounded-lg px-3 py-3 text-muted hover:bg-soft aria-[current=page]:bg-soft aria-[current=page]:text-foreground"
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center justify-between gap-3 border-t border-border px-3 pt-3 text-sm text-muted">
              <span>{t.language}</span>
              <LanguageSwitcher />
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 px-3 text-sm text-muted">
              <span className="truncate">{user?.username}</span>
              <button type="button" onClick={logout} className="rounded-lg border border-border px-4 py-2 font-medium text-foreground">
                {t.logout}
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { isAuthenticated, user } = useAuth();
  const { isFeatureEnabled } = useLicense();
  const pathname = usePathname();
  const systemVersion = useSystemVersion();
  // system.version (Premium): GET /api/version -> hosted display. system.update_check (CE): CE display.
  const hostedVersionEnabled = isFeatureEnabled(SYSTEM_VERSION);
  const ceVersionEnabled = !hostedVersionEnabled && isFeatureEnabled(SYSTEM_UPDATE_CHECK);
  const [version, setVersion] = useState<string | null>(null);
  const setupRequired = !!user?.mfaSetupRequired;

  useEffect(() => {
    if (isAuthenticated && !setupRequired && hostedVersionEnabled && typeof window !== 'undefined') {
      // Kurze Verzögerung um sicherzustellen, dass das Token verfügbar ist
      const timer = setTimeout(() => {
        getVersion()
          .then((info) => setVersion(info.version))
          .catch((err) => console.error('Failed to fetch version', err));
      }, 100);

      return () => clearTimeout(timer);
    }
  }, [isAuthenticated, setupRequired, hostedVersionEnabled]);

  if (!isAuthenticated || setupRequired || (!hostedVersionEnabled && !ceVersionEnabled) || isAuthRoute(pathname)) {
    return null;
  }

  if (!hostedVersionEnabled) {
    if (!systemVersion?.currentVersion) return null;
    return (
      <footer className="mt-auto border-t border-border py-5">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 text-xs text-muted sm:px-8">
          <span>Controla</span>
          <span className="font-mono">v{systemVersion.currentVersion}</span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="mt-auto border-t border-border py-5">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-5 text-xs text-muted sm:px-8">
        <span>Controla · {HOSTED_OFFER_NAME}</span>
        {version ? (
          <span className="font-mono">v{version}</span>
        ) : (
          <span className="h-3 w-16 animate-pulse rounded bg-soft" />
        )}
      </div>
    </footer>
  );
}

// Central login guard: every page outside AUTH_ROUTES is only mounted with a valid
// session, so pages neither flash their content nor start API calls without one. While the
// team requires 2FA that the user has not set up, the setup replaces every protected page.
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const t = useMessages(shell);
  const isPublic = isAuthRoute(pathname);
  const needsLogin = !isPublic && !isLoading && !isAuthenticated;

  useEffect(() => {
    if (needsLogin) router.replace('/login');
  }, [needsLogin, router]);

  if (!isPublic && (isLoading || !isAuthenticated)) {
    return <p role="status" className="text-muted">{t.loading}</p>;
  }
  if (!isPublic && user?.mfaSetupRequired) return <MfaSetupGate />;
  return <>{children}</>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useMessages(shell);
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 Minute
        refetchOnWindowFocus: false,
      },
    },
  }));

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LicenseProvider>
          <ThemeProvider>
            <LocaleEffects />
            <div className="relative flex min-h-screen flex-col">
              <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:block focus:bg-foreground focus:p-4 focus:text-background"
              >
                {t.skipToContent}
              </a>
              <Navigation />
              <AuthPageLanguageSwitcher />
              <UpdateHint />
              <RoleForbiddenToast />
              <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-5 py-10 sm:px-8">
                <AuthGuard>{children}</AuthGuard>
              </main>
              <Footer />
            </div>
          </ThemeProvider>
        </LicenseProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
