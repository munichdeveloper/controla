// jsdom is an English browser; the tests expect the German texts unless they choose otherwise.
if (typeof window !== 'undefined' && window.navigator) {
  Object.defineProperty(window.navigator, 'language', { configurable: true, get: () => 'de-DE' });
  Object.defineProperty(window.navigator, 'languages', { configurable: true, get: () => ['de-DE', 'de'] });
}
