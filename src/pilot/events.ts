// Which parts of the page were used. First-party, best effort and never in the player's way.
import { eventsUrl, remote } from './api';

export type Kind = 'page_view' | 'map_preview_viewed' | 'town_selected' | 'map_download_initiated' | 'map_revisited'
  | 'map_shared' | 'rating_prompt_shown' | 'rating_prompt_dismissed';
export type Source = 'home' | 'shared' | 'auto' | 'history' | 'prompt' | 'after_download' | 'report' | 'still_playing'
  | 'did_not_play' | 'remind_later' | 'copy' | 'native';
type Details = { map_code?: string; town?: string; source?: Source };

// One random number for this tab, gone when it closes.
export const pageSession = (() => {
  const key = 'valley-pilot:page';
  try {
    const known = sessionStorage.getItem(key);
    if (known) return known;
    const made = crypto.randomUUID();
    sessionStorage.setItem(key, made);
    return made;
  } catch { return crypto.randomUUID(); }
})();

const silent = (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true || navigator.doNotTrack === '1';
let queue: ({ id: string; kind: Kind } & Details)[] = [];
let timer: number | undefined;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  while (queue.length) {
    const events = queue.splice(0, 20);
    try {
      void fetch(eventsUrl, {
        method: 'POST', keepalive: true, credentials: remote ? 'include' : 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Valley-Request': '1' },
        body: JSON.stringify({ session: pageSession, events }),
      }).catch(() => undefined);
    } catch { /* Nothing depends on an event. */ }
  }
}

export function track(kind: Kind, details: Details = {}) {
  if (silent) return;
  queue.push({ id: crypto.randomUUID(), kind, ...details });
  timer ??= window.setTimeout(flush, 300);
}

addEventListener('pagehide', flush);
