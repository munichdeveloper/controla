// Runs before first paint (app/layout.js). No imports: the server layout uses this file.

export const LOCALE_STORAGE_KEY = 'controla.locale';
/** Set on <html> while the German server markup is hidden until it is shown in English. */
export const LOCALE_PENDING_ATTRIBUTE = 'data-locale-pending';
/** Shows the page anyway if the app does not take over, e.g. when a script fails to load. */
export const LOCALE_PENDING_TIMEOUT_MS = 3000;

// Same rule as getLocale() in ./index: stored choice, else the first browser language.
export const LOCALE_BOOT_SCRIPT = `(function(){try{var s=null;try{s=localStorage.getItem('${LOCALE_STORAGE_KEY}')}catch(e){}var l=(navigator.languages&&navigator.languages[0])||navigator.language||'';if(s==='de'||(s!=='en'&&/^de/i.test(l)))return;var d=document.documentElement;d.lang='en';d.setAttribute('${LOCALE_PENDING_ATTRIBUTE}','');setTimeout(function(){d.removeAttribute('${LOCALE_PENDING_ATTRIBUTE}')},${LOCALE_PENDING_TIMEOUT_MS})}catch(e){}})();`;
