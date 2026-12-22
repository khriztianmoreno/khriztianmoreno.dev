// Picks the page language. LiveDemo always loads index.html without a query
// string, so when the page runs inside the blog's iframe it reads the parent's
// path instead: Spanish posts live under /es/.

export const SUPPORTED = ['es', 'en'];

export function resolveLang(win = window) {
  const fromQuery = new URLSearchParams(win.location.search).get('lang');
  if (SUPPORTED.includes(fromQuery)) return fromQuery;

  try {
    if (win.parent && win.parent !== win) {
      const parentPath = win.parent.location.pathname;
      return parentPath === '/es' || parentPath.startsWith('/es/') ? 'es' : 'en';
    }
  } catch {
    // Cross-origin parent: fall through to the browser's language.
  }

  const browser = (win.navigator.language || 'en').toLowerCase();
  return browser.startsWith('es') ? 'es' : 'en';
}
