// "Später einrichten" is remembered per user for the browser session. The in-memory set
// keeps the overview from redirecting again when sessionStorage is unavailable.
const dismissedInMemory = new Set<string>();

const storageKey = (username: string) => `controla.setup.later:${username}`;

export function dismissSetup(username: string): void {
  dismissedInMemory.add(username);
  try {
    window.sessionStorage.setItem(storageKey(username), 'true');
  } catch { /* storage unavailable */ }
}

export function isSetupDismissed(username: string): boolean {
  if (dismissedInMemory.has(username)) return true;
  try {
    return window.sessionStorage.getItem(storageKey(username)) === 'true';
  } catch {
    return false;
  }
}
