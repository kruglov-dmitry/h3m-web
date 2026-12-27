// Small things every part of the page uses.
import { ApiError } from './api';

export const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const townName = (town: string) => town.charAt(0).toUpperCase() + town.slice(1);
export const mapNumber = (code: string) => `Map #${code}`;
export const day = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// "today", "yesterday" or "5 days ago" by the calendar, then the date.
export function ago(date: string) {
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(new Date(date))) / 86_400_000);
  return days > 14 ? `on ${day(date)}` : new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.max(0, days), 'day');
}

export function button(text: string, action: () => void, label = text, kind = 'secondary') {
  const made = document.createElement('button');
  made.type = 'button';
  made.className = kind;
  made.textContent = text;
  if (label !== text) made.setAttribute('aria-label', label);
  made.addEventListener('click', action);
  return made;
}

// The picture on a button or beside a label. Its name is the text next to it.
export function icon(name: string) {
  const made = document.createElement('span');
  made.className = `icon icon-${name}`;
  made.setAttribute('aria-hidden', 'true');
  return made;
}

function holds(item: HTMLElement) {
  // What lies in a closed menu is reached by the menu's own button.
  const menu = item.closest('details.menu:not([open])');
  if (menu) item = menu.querySelector('summary')!;
  if (!item.getClientRects().length) return false; // A hidden control keeps the focus for a moment.
  item.focus({ preventScroll: true });
  return document.activeElement === item;
}

// Puts the focus back after a change of the page took away what held it: on the same control, on the one
// that replaced it, or on the fallback. A focus the player has moved since stays where it is.
export function refocus(held: Element | null | undefined, fallback?: HTMLElement) {
  if (!held || held === document.body) return;
  const now = document.activeElement as HTMLElement | null;
  if (now && now !== document.body && now !== held && now.getClientRects().length) return;
  if (held.isConnected && holds(held as HTMLElement)) return;
  const label = held.getAttribute('aria-label');
  const next = label && !held.isConnected ? document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`) : null;
  if (!(next && holds(next)) && fallback) holds(fallback);
}

export function notify(text: string) {
  element('notice-text').textContent = text;
  element('notice').hidden = false;
}

export function explain(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong on this page. Reload it and try again.';
  const again = error.retryAfter > 5400 ? `in about ${Math.ceil(error.retryAfter / 3600)} hours`
    : error.retryAfter > 90 ? `in about ${Math.ceil(error.retryAfter / 60)} minutes`
    : error.retryAfter ? `in ${error.retryAfter} ${error.retryAfter === 1 ? 'second' : 'seconds'}` : 'in a minute';
  const reference = error.reference ? ` Reference: ${error.reference}` : '';
  switch (error.code) {
    case 'network': return 'The server did not answer. It runs on a home computer that is sometimes asleep or offline, '
      + 'so try again later.';
    case 'daily_limit': return `You have reached today’s limit for this. Try again ${again}.`;
    case 'site_full': return `The site has reached today’s limit for everyone. Try again ${again}.`;
    case 'limited': return `Too many requests right now. Try again ${again}.`;
    case 'unavailable': return `The service is paused or busy. Try again ${again}.`;
    case 'generation_failed': return `This map did not work out, so nothing was saved. Try again to get another one.${reference}`;
    case 'pending': return 'Your map is still being made. Try again in a moment to collect it.';
    case 'opponent_unavailable': return 'The AI strength options changed. Choose a strength and try again.';
    case 'town_unavailable': return 'This town cannot be chosen right now. Take another one or Random.';
    case 'deleted': return 'That adventure was already removed. Press the button again to start a new one.';
    case 'key_conflict': return 'That request could not be continued. Press the button again to start over.';
    case 'not_found': return 'This map or adventure could not be found.';
    case 'forbidden': return 'The server refused this request. Reload the page and try again.';
    case 'session_required': return 'This site needs a cookie to remember your adventures. Allow cookies for it and try again.';
    default: return `The server had a problem. Try again in a minute.${reference}`;
  }
}
