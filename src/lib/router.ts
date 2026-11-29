import { useEffect, useState } from 'react';

export interface Route { path: string; parts: string[]; q: URLSearchParams }
function parse(): Route {
  const h = location.hash.replace(/^#/, '') || '/today';
  const [p, qs] = h.split('?');
  return { path: p, parts: p.split('/').filter(Boolean), q: new URLSearchParams(qs ?? '') };
}
export function useRoute(): Route {
  const [r, setR] = useState(parse);
  useEffect(() => { const f = () => { setR(parse()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return r;
}
export function nav(path: string, replace = false) {
  const h = '#' + path;
  if (replace) { history.replaceState(null, '', h); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else location.hash = path;
}
export function back(fallback = '/today') { if (history.length > 1) history.back(); else nav(fallback); }
