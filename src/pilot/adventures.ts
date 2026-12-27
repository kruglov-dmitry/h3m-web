// The list of adventures and the question for a returning player.
import { downloadUrl, previewUrl, type Play } from './api';
import { pageSession, track } from './events';
import { answer, labels, stars, unsentName, type Unsent } from './rating';
import { read, write } from './storage';
import { opponentDetails, opponentSummary } from './opponent';
import { ago, button, day, element, icon, mapNumber, refocus, townName } from './ui';

export type Actions = { share(play: Play): void; report(play: Play): void; install(play: Play): void; remove(play: Play): void };

function state(play: Play): [string, string] {
  if (play.enjoyment) return ['rated', `Rated ${play.enjoyment} of 5`
    + (labels[play.enjoyment - 1] ? `, ${labels[play.enjoyment - 1].toLowerCase()}` : '')];
  if (play.outcome === 'in_progress') return ['playing', 'Still playing'];
  if (play.outcome === 'not_played') return ['skipped', 'Not played'];
  return play.feedback_revision ? ['answered', 'Answers saved'] : ['unrated', 'Not rated yet'];
}

const thumbs = new Map<string, HTMLImageElement>();
function thumb(code: string) {
  let image = thumbs.get(code);
  if (!image) {
    image = document.createElement('img');
    image.className = 'thumb';
    image.alt = '';
    image.loading = 'lazy';
    image.width = 112;
    image.height = 76;
    // Without a picture the frame shows the fog behind it.
    image.addEventListener('error', event => (event.target as HTMLElement).classList.add('missing'));
    image.src = previewUrl(code);
    thumbs.set(code, image);
  }
  return image;
}

function menu(play: Play, actions: Actions) {
  const made = document.createElement('details');
  made.className = 'menu';
  const opener = document.createElement('summary');
  opener.setAttribute('aria-label', `More actions for ${play.name}`);
  opener.title = 'More actions';
  opener.textContent = '•••';
  const list = document.createElement('div');
  list.className = 'menu-list';
  const code = document.createElement('p');
  code.className = 'map-code';
  code.textContent = mapNumber(play.map_code);
  list.append(
    button('Tell us more', () => actions.report(play), `Tell us more about ${play.name}`, 'plain'),
    button('How to install', () => actions.install(play), `How to install ${play.name}`, 'plain'),
    button('Remove', () => actions.remove(play), `Remove ${play.name}`, 'plain'), code);
  // Before the action itself, so that a dialog gives the focus back to the menu's button.
  list.addEventListener('click', event => {
    if (!(event.target as Element).closest('button')) return;
    made.open = false;
    opener.focus({ preventScroll: true });
  }, true);
  made.append(opener, list);
  return made;
}

// A menu closes when the player turns to something else.
document.addEventListener('click', event => {
  document.querySelectorAll<HTMLDetailsElement>('details:is(.menu, .hint)[open]').forEach(open => {
    if (!open.contains(event.target as Node)) open.open = false;
  });
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll<HTMLDetailsElement>('details:is(.menu, .hint)[open]').forEach(open => {
    open.open = false;
    open.querySelector('summary')!.focus();
  });
});

function row(play: Play, actions: Actions) {
  const item = document.createElement('li');
  const [status, words] = state(play);
  item.dataset.status = status;
  item.dataset.play = play.id;
  const about = document.createElement('div');
  about.className = 'about';
  const name = document.createElement('strong');
  name.textContent = play.name;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = [play.town ? townName(play.town) : '', day(play.downloaded_at ?? play.created_at)].filter(Boolean).join(' · ');
  const told = document.createElement('span');
  // The stars show these two already.
  told.className = status === 'rated' || status === 'unrated' ? 'state unseen' : 'state';
  told.textContent = words;
  about.append(name, meta);
  if (play.opponent) about.append(opponentDetails(play.opponent));
  about.append(told);
  const buttons = document.createElement('div');
  buttons.className = 'actions';
  const link = document.createElement('a');
  link.className = 'button secondary';
  link.href = downloadUrl(play.map_code);
  link.download = play.file_name;
  link.dataset.source = 'history';
  link.append(icon('download'), 'Download again');
  link.setAttribute('aria-label', `Download ${play.name} again`);
  const send = button('Share', () => actions.share(play), `Share ${play.name}`);
  send.prepend(icon('share'));
  buttons.append(link, send, menu(play, actions));
  item.append(thumb(play.map_code), about, stars('row', play, 'Your rating', false), buttons);
  return item;
}

// Maps that were never downloaded stay out of the list, unless the player said something about them.
export const listed = (play: Play) => Boolean(play.downloaded_at || play.feedback_revision);

export function renderList(plays: Play[], more: boolean, actions: Actions) {
  const played = plays.filter(listed);
  const focused = document.activeElement as HTMLElement | null;
  const open = document.querySelector<HTMLElement>('#games li:has(details.menu[open])')?.dataset.play;
  element('adventures').hidden = !played.length;
  element('games').replaceChildren(...played.map(play => row(play, actions)));
  const menuOf = open && document.querySelector<HTMLDetailsElement>(`#games li[data-play="${CSS.escape(open)}"] details.menu`);
  if (menuOf) menuOf.open = true;
  element('more').hidden = !more;
  refocus(focused);
}

// ---- Welcome back ----

type Seen = { sessions: string[]; until?: number };
const seenName = (id: string) => `prompt:${id}`;
const dayLong = 86_400_000;
let asked: string | undefined; // One question for each page load.
export const asking = () => asked;

// Chosen once, when the list first arrives, so that a download does not bring its question at once.
export function chooseQuestion(plays: Play[], hours: number) {
  const due = plays.filter(play => {
    if (!play.downloaded_at || Date.now() - Date.parse(play.downloaded_at) < hours * 3_600_000) return false;
    // An answer that is still on its way counts too.
    const { enjoyment, outcome } = { ...play, ...read<Unsent>(unsentName(play.id))?.answers };
    if (enjoyment || outcome === 'not_played' || outcome === 'load_failed') return false;
    const seen = read<Seen>(seenName(play.id));
    return !seen || (!(seen.until! > Date.now()) && (seen.sessions.length < 5 || seen.sessions.includes(pageSession)));
  }).sort((a, b) => Date.parse(b.downloaded_at!) - Date.parse(a.downloaded_at!))[0];
  if (!due) return;
  asked = due.id;
  const seen = read<Seen>(seenName(due.id)) ?? { sessions: [] };
  if (!seen.sessions.includes(pageSession)) write(seenName(due.id), { ...seen, sessions: [...seen.sessions, pageSession] });
  track('rating_prompt_shown', { map_code: due.map_code, source: 'prompt' });
}

export function renderQuestion(plays: Play[]) {
  const play = plays.find(item => item.id === asked);
  element('welcome').hidden = !play;
  if (!play) return;
  element('welcome-question').textContent = `How was ${play.name}?`;
  element('welcome-meta').textContent =
    [`Downloaded ${ago(play.downloaded_at!)}`, play.town ? townName(play.town) : '', 'Medium', opponentSummary(play.opponent)].filter(Boolean).join(' · ');
  const widget = stars('welcome', play, '');
  if (element('welcome-stars').firstChild !== widget) element('welcome-stars').replaceChildren(widget);
  element('welcome-actions').hidden = Boolean(play.enjoyment);
}

export function dismiss(plays: Play[], source: 'still_playing' | 'did_not_play' | 'remind_later') {
  const play = plays.find(item => item.id === asked);
  if (!play) return;
  const wait = { still_playing: 2 * dayLong, did_not_play: 0, remind_later: dayLong }[source];
  write(seenName(play.id), { sessions: read<Seen>(seenName(play.id))?.sessions ?? [], until: Date.now() + wait });
  track('rating_prompt_dismissed', { map_code: play.map_code, source });
  const held = document.activeElement;
  asked = undefined;
  element('welcome').hidden = true;
  refocus(held, element('pane-title'));
  element('status').textContent = { still_playing: 'Enjoy your game. We will ask again in a few days.',
    did_not_play: `All right. We will not ask about ${play.name} again.`,
    remind_later: 'We will ask again tomorrow.' }[source];
  if (source === 'still_playing') void answer(play, { outcome: 'in_progress' });
  if (source === 'did_not_play') void answer(play, { outcome: 'not_played' });
}
