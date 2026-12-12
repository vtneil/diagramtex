// The appearance: <html data-theme="light" | "dark">, which tokens.css switches on. applyTheme('system') follows the
// system's setting (prefers-color-scheme) as it changes; 'light' and 'dark' fix it. DiagramTeX sets data-theme itself,
// before its first paint (an inline script), and doesn't call this.
export type Theme = 'system' | 'light' | 'dark';
let stop: (() => void) | null = null;
/** Set the appearance on `root` (the page's <html> by default). Returns the theme it resolved to. */
export function applyTheme(theme: Theme = 'system', root?: HTMLElement): 'light' | 'dark' {
  stop?.(); stop = null;
  const el = root ?? document.documentElement;
  if (theme !== 'system') { el.dataset.theme = theme; return theme; }
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const set = () => { el.dataset.theme = mq.matches ? 'dark' : 'light'; };
  set();
  mq.addEventListener('change', set);
  stop = () => mq.removeEventListener('change', set);
  return mq.matches ? 'dark' : 'light';
}
