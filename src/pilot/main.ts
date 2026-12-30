import './style.css';
import { ApiError, codePattern, deletePlay, downloadUrl, hadSession, hidePlay, listPlays, openSession, previewUrl,
  readMap, readOptions, remote, unreachable, type FeedbackState, type MapInfo, type OpponentRequest, type Play } from './api';
import { asking, chooseQuestion, dismiss, listed, renderList, renderQuestion } from './adventures';
import { pageSession, track } from './events';
import { townPortrait } from './icons';
import { closeReport, forget, noticeAnswer, openedFor, openReport, orphan, renderOrphans, setUpReport } from './panel';
import { flush, justRated, repaint, setUp, stars, unsentName } from './rating';
import { start, unfinished, unfinishedTown, unfinishedOpponent } from './start';
import { opponentChoice, opponentDetails, setOpponentCapability } from './opponent';
import { read, remove, write } from './storage';
import { button, element, explain, icon, mapNumber, notify, refocus, townName } from './ui';

// The public page cannot send a header that forbids framing, so it refuses by itself.
if (remote && window.top !== window.self) {
  document.body.textContent = 'Open this page in its own tab.';
  throw new Error('framed');
}

const status = element('status');
const download = element<HTMLAnchorElement>('download');
const preview = element<HTMLImageElement>('preview');
const announce = element('announce');
const install = element<HTMLDetailsElement>('install');
const towns = element('towns');
const codeField = element<HTMLInputElement>('code');
const removeDialog = element<HTMLDialogElement>('remove-dialog');
const siteName = 'H3M Forge';
const homeTitle = `${siteName} — Heroes III Random Map Generator`;

// Both kinds of link open a map. A plain file host has no rewrites, so the public page shares the second.
const asked = location.pathname.match(/^\/m\/([^/]+)\/?$/)?.[1] ?? new URLSearchParams(location.search).get('m');
const mapPath = (code: string) => remote ? `/?m=${code}` : `/m/${code}`;
const linked = asked?.toUpperCase();
const sharedCode = linked && codePattern.test(linked) ? linked : undefined;

let plays: Play[] = [];
let cursor: string | null = null;
let current: Play | undefined;
let shared: MapInfo | null | undefined; // The linked map. null when there is none under its code.
let leftLink = !sharedCode; // Whether the page has moved on from the linked map.
let loaded = false; // Whether the list has answered, well or badly.
let busy = false;
let retry: (() => void) | undefined;
let ready: Promise<boolean> | undefined;
let expired = false;
let autoMade: string | undefined;
let townList: string[] = [];
let town = ''; // Chosen in the town list. Empty is Random.
const clicked = new Set<string>(); // Downloads started on this page.

// ---- The map on show ----

const linking = () => !leftLink && !current && shared !== null;

function picture(map?: MapInfo, code = map?.map_code ?? '') {
  if (preview.dataset.code !== code) {
    preview.dataset.code = code;
    preview.hidden = true; // The fog behind it stays.
    element('preview-caption').hidden = true;
    if (code) preview.src = previewUrl(code);
    else preview.removeAttribute('src');
  }
  preview.alt = map ? `Your starting valley in ${map.name}: the land around your town. The rest is hidden by fog.` : '';
}

const seen = new Set<string>();
preview.addEventListener('load', () => {
  const code = preview.dataset.code;
  if (!code || !preview.src.endsWith(previewUrl(code))) return;
  preview.hidden = false;
  if (!seen.has(code)) {
    seen.add(code);
    track('map_preview_viewed', { map_code: code, source: code === sharedCode && !leftLink ? 'shared' : 'home' });
  }
});

preview.addEventListener('error', () => {
  const code = preview.dataset.code;
  if (code && preview.src.endsWith(previewUrl(code))) element('preview-caption').hidden = false;
});

let explained: string | undefined; // Instructions open by themselves once, when a download starts.

function renderPane() {
  const offered = linking();
  const map: MapInfo | undefined = current ?? (offered ? shared ?? undefined : undefined);
  const code = current?.map_code ?? (offered ? sharedCode : undefined);
  const downloaded = Boolean(current && (current.downloaded_at || clicked.has(current.id)));
  const state = current ? downloaded ? 'downloaded' : 'ready'
    : offered ? 'shared'
    : !loaded || busy ? 'loading' : retry ? 'error' : 'empty';
  element('adventure').dataset.state = state;
  element('pane-title').textContent = map?.name ?? (code ? mapNumber(code) : 'New map');
  element('pane-note').hidden = state !== 'shared';
  element('map-id').hidden = !code;
  element('current-code').textContent = code ? mapNumber(code) : '';
  element('fact-town').hidden = !map?.town;
  element('current-town').textContent = map?.town ? townName(map.town) : '';
  const opponent = element('current-opponent');
  opponent.hidden = !map?.opponent;
  if (map?.opponent && opponent.dataset.code !== code) {
    opponent.replaceChildren(opponentDetails(map.opponent));
    opponent.dataset.code = code;
  } else if (!map?.opponent) {
    opponent.replaceChildren();
    delete opponent.dataset.code;
  }
  picture(map, code ?? '');

  const offer = state === 'ready' || state === 'shared';
  element('prepare').hidden = Boolean(current) || offered || state === 'loading';
  download.hidden = !offer;
  if (code) {
    download.href = downloadUrl(code);
    download.download = map?.file_name ?? `${code}.h3m`;
  }
  const rated = Boolean(current && justRated(current.id, 'after'));
  element('after').hidden = !downloaded;
  if (downloaded) {
    element('step-file').textContent = current!.file_name;
    element('step-name').textContent = current!.name;
    const moment = `${current!.id} ${clicked.has(current!.id)}`;
    if (explained !== moment) install.open = clicked.has(current!.id);
    explained = moment;
    const slot = element('after-stars');
    // The welcome question already asks about this one.
    const widget = asking() === current!.id ? undefined : stars('after', current!, 'Played it? Rate this map');
    if (slot.firstChild !== widget) slot.replaceChildren(...widget ? [widget] : []);
  }
  const again = element<HTMLAnchorElement>('download-again');
  again.hidden = !downloaded;
  if (current) {
    again.href = downloadUrl(current.map_code);
    again.download = current.file_name;
  }
  const thanked = downloaded && rated && asking() !== current!.id;
  const shown = Boolean(current) || offered;
  element('generate').hidden = !shown || thanked;
  for (const id of ['generate', 'prepare']) element<HTMLButtonElement>(id).disabled = busy || !loaded;
  // The player has the file, so the next map is the main thing to do.
  element('generate').className = downloaded ? 'primary' : 'secondary';
  element('town-choice').hidden = !townList.length;
  element('share').hidden = !code;
  element('tell-more').hidden = !current || !(downloaded || current.feedback_revision) || thanked;
  element('retry').hidden = !retry || busy || !element('prepare').hidden;
  element('pane-actions').hidden = !shown;

  document.title = !leftLink && sharedCode && shared !== null ? `${shared?.name ?? mapNumber(sharedCode)} · ${siteName}` : homeTitle;
}

function render() {
  renderPane();
  renderList(plays, Boolean(cursor), { share: play => void share(play), report: play => void openReport(play),
    install: explainInstall, remove: askRemove });
  renderQuestion(plays);
  renderOrphans();
  repaint();
}

// Shows a play, and remembers it for the next visit.
function show(play: Play | undefined) {
  current = play;
  if (play) write('current', play.id);
}

function leaveLink() {
  if (leftLink) return;
  leftLink = true;
  history.replaceState(null, '', '/');
}

// ---- Expired sessions ----

const expiredText = 'Your session expired, so earlier adventures and reports can no longer be opened from this browser. ' +
  'Reports you already sent are kept. To report on a map again, open it by its code and start a new report.';

function sessionExpired() {
  expired = true;
  plays = [];
  cursor = null;
  current = undefined;
  orphan();
  notify(expiredText);
  render();
}

// Every request that needs an existing session reports its loss here.
async function lost(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== 'session_required') return false;
  if (hadSession()) sessionExpired();
  await openSession().catch(() => undefined); // The next action tries again.
  return true;
}

// ---- Adventures ----

function addPlay(play: Play) {
  plays = [play, ...plays.filter(other => other.id !== play.id)]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

// Whether the list is known.
async function loadGames(next?: string) {
  const more = element<HTMLButtonElement>('more');
  more.disabled = true;
  try {
    // Maps that were never downloaded are not listed, so a page may bring nothing to show.
    for (let from = next, pages = 0; pages < 10; ++pages) {
      const page = await listPlays(from);
      const known = new Set(plays.map(play => play.id));
      plays = [...plays, ...page.items.filter(play => !known.has(play.id))];
      cursor = page.next_cursor;
      // Answers that could not be saved last time.
      for (const play of page.items) if (read(unsentName(play.id))) void flush(play);
      if (!cursor || page.items.some(listed)) break;
      from = cursor;
    }
    if (!next) {
      const stored = read<string>('current');
      current ??= !leftLink ? plays.find(play => play.map_code === sharedCode)
        : plays.find(play => play.id === stored) ?? plays[0];
    }
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'session_required' && !hadSession()) return true; // A first visit.
    if (!await lost(error)) notify(`Your adventures could not be loaded. ${explain(error)}`);
    return false;
  } finally {
    more.disabled = false;
    if (next) render();
  }
}

function chooseTown(name: string) {
  town = name;
  element('town-chosen').textContent = name ? townName(name) : 'Random';
  towns.querySelectorAll<HTMLElement>('.town').forEach(other => other.setAttribute('aria-pressed', String(other.dataset.town === name)));
}

// Choosing only marks the town. A map is made when the player asks for one.
function renderTowns() {
  towns.replaceChildren(...['', ...townList].map(name => {
    const label = name ? townName(name) : 'Random';
    const made = button('', () => {
      chooseTown(name);
      if (name) track('town_selected', { town: name, source: leftLink ? 'home' : 'shared' });
    }, label, 'town');
    made.title = label;
    made.dataset.town = name;
    made.append(townPortrait(name) ?? (name ? label : icon('random')));
    return made;
  }));
  chooseTown(town);
}

// Without the list the page works as it did before there was a choice.
async function loadOptions() {
  const options = await readOptions().catch(() => undefined);
  const version = element('generator-version');
  const number = options?.profile_version;
  version.hidden = typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1;
  version.textContent = version.hidden ? '' : `· Generator v${number}`;
  if (!options) return undefined;
  townList = options.towns;
  const chosen = town || unfinishedTown() || '';
  town = townList.includes(chosen) ? chosen : '';
  renderTowns();
  setOpponentCapability(options.opponent);
  return options;
}

function setBusy(next: boolean) {
  busy = next;
  for (const id of ['prepare', 'generate', 'town-choice', 'opponent-choice', 'retry'])
    element<HTMLButtonElement>(id).disabled = next;
  if (next) download.setAttribute('aria-disabled', 'true');
  else download.removeAttribute('aria-disabled');
  element('progress').hidden = !next;
}

// A new map, or a play of the map with this code. A failure leaves the shown map as it was.
async function begin(mapCode?: string, message = mapCode ? 'Opening the map…' : 'Making your map…', asked?: string, opponent?: OpponentRequest) {
  if (busy) return undefined;
  const held = document.activeElement;
  setBusy(true);
  retry = undefined;
  element('share-fallback').hidden = true;
  status.textContent = message;
  renderPane();
  await ready; // A late answer about the old session must not hide the new game.
  try {
    const { created, play } = await start(mapCode, asked, {
      waiting: () => { status.textContent = 'Still working on it. Keep this page open…'; },
      expired: sessionExpired,
    }, mapCode ? undefined : opponent);
    if (mapCode !== sharedCode) leaveLink();
    addPlay(play);
    show(play);
    status.textContent = '';
    announce.textContent = created || !mapCode ? `New map: ${play.name}` : play.name;
    return play;
  } catch (error) {
    status.textContent = explain(error);
    const code = error instanceof ApiError ? error.code : '';
    if (code === 'town_unavailable' || code === 'opponent_unavailable') await loadOptions();
    else retry = () => void begin(mapCode, message, asked, opponent);
    return undefined;
  } finally {
    setBusy(false);
    render();
    refocus(held, element('pane-title'));
  }
}

// For the town that is chosen in the list.
async function another() {
  const play = await begin(undefined, undefined, town || undefined, opponentChoice());
  if (play) element('adventure').scrollIntoView({ block: 'nearest' });
}

async function share(map: { map_code: string; name?: string }) {
  const url = location.origin + mapPath(map.map_code);
  const name = map.name ?? mapNumber(map.map_code);
  const source = typeof navigator.share === 'function' ? 'native' : 'copy';
  element('share-fallback').hidden = true;
  if (source === 'native') try {
    await navigator.share({ title: `${name} · ${siteName}`, url });
    track('map_shared', { map_code: map.map_code, source });
    return;
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = `Link to ${name} copied.`;
    track('map_shared', { map_code: map.map_code, source: 'copy' });
  } catch {
    const field = element<HTMLInputElement>('share-url');
    field.value = url;
    element('share-fallback').hidden = false;
    status.textContent = `Copy the link to ${name} below.`;
    field.focus();
    field.select();
  }
  if (!busy) status.scrollIntoView({ block: 'nearest' });
}

function explainInstall(play: Play) {
  element('help-file').textContent = play.file_name;
  element('help-name').textContent = play.name;
  element<HTMLDialogElement>('help-dialog').showModal();
}

let removing: Play | undefined;
function askRemove(play: Play) {
  removing = play;
  element('remove-text').textContent = `${play.name} will leave your list. Your answers are kept unless you delete them. `
    + 'The map file stays available to anyone with its code.';
  removeDialog.showModal();
}

async function removePlay(play: Play, erase: boolean) {
  try {
    await (erase ? deletePlay : hidePlay)(play.id);
  } catch (error) {
    // An earlier attempt may have worked although its answer was lost.
    if (!(error instanceof ApiError && error.code === 'not_found')) {
      if (!await lost(error)) status.textContent = `${play.name} was not removed. ${explain(error)}`;
      return;
    }
  }
  if (erase) forget(play.id);
  plays = plays.filter(other => other.id !== play.id);
  if (play.map_code === sharedCode) leaveLink();
  if (current?.id === play.id) {
    current = undefined;
    show(plays[0]);
  }
  if (openedFor() === play.id) closeReport();
  const held = document.activeElement;
  render();
  refocus(held, plays.some(listed) ? element('adventures') : element('pane-title'));
  status.textContent = `${play.name} was removed from your list.`;
}

// What the server now holds for a play.
function saved(play: Play, state: FeedbackState, detailed = false) {
  if (state.revision < play.feedback_revision ||
    plays.some(item => item.id === play.id && item.feedback_revision > state.revision)) return;
  if (!detailed) noticeAnswer(play, state);
  const answers = state.answers ?? {};
  for (const item of [play, ...plays.filter(other => other.id === play.id)]) {
    item.feedback_revision = state.revision;
    item.questionnaire_version = state.questionnaire_version;
    item.enjoyment = (answers.enjoyment as number | undefined) ?? null;
    item.outcome = (answers.outcome as Play['outcome'] | undefined) ?? null;
  }
  render();
}

// ---- Downloads ----

// A file from another address cannot fail quietly: the browser would leave for an error page.
function guard(event: Event, link: HTMLAnchorElement) {
  if (!remote || !unreachable()) return true;
  event.preventDefault();
  void readOptions().then(() => location.assign(link.href), error => notify(explain(error)));
  return false;
}

function mark(code: string) {
  const play = plays.find(item => item.map_code === code);
  if (!play) return;
  play.downloaded_at ??= new Date().toISOString();
  clicked.add(play.id);
  // After the click has done its work.
  setTimeout(() => {
    const onButton = document.activeElement === download;
    render();
    if (onButton && download.hidden) element('pane-title').focus({ preventScroll: true });
  });
}

// One click joins a shared map and then downloads it. The file is offered even when joining fails.
async function joinThenDownload() {
  if (busy || !sharedCode) return;
  const file = document.createElement('a');
  file.href = download.href;
  file.download = download.download;
  file.dataset.direct = '';
  file.hidden = true;
  const play = await begin(sharedCode);
  document.body.append(file);
  file.click();
  file.remove();
  if (play) mark(play.map_code);
}

document.addEventListener('click', event => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[download]');
  if (!link) return;
  if ('direct' in link.dataset) { guard(event, link); return; }
  const code = link.href.match(/\/maps\/([A-Z0-9]+)\/download$/)?.[1];
  if (!code) return;
  const joining = link === download && linking();
  const source = link === download ? joining ? 'shared' : current?.id === autoMade ? 'auto' : 'home'
    : link.id === 'download-again' ? 'after_download' : 'history';
  if (link === download && busy) { event.preventDefault(); return; }
  track('map_download_initiated', { map_code: code, source });
  if (joining) {
    event.preventDefault();
    void joinThenDownload();
  } else if (guard(event, link)) mark(code);
});

// ---- Opening a map by its code ----

// A code in any case, with or without "Valley", "Map" or "#", or a whole link.
function parseCode(text: string) {
  const typed = text.trim();
  const found = typed.match(/(?:\/m\/|[?&]m=)([A-Za-z0-9]{10})(?![A-Za-z0-9])/)?.[1]
    ?? typed.replace(/^(?:(?:valley|map)(?:[\s-]+|(?=#)))?#?\s*/i, '');
  const code = found.toUpperCase();
  return codePattern.test(code) ? code : undefined;
}

// ---- Wiring ----

setUp({ saved, lost, changed: render,
  report: (play, saving) => {
    if (openedFor() !== play.id) void openReport(play, undefined, saving);
    else {
      element('report').scrollIntoView({ block: 'start' });
      element('report-title').focus({ preventScroll: true });
    }
  }, thanks: play => {
    const generate = button('Generate new map', () => void another(), undefined, 'primary');
    generate.title = element('generate-description').textContent!;
    generate.setAttribute('aria-describedby', 'generate-description');
    return [button('Tell us more', () => void openReport(play)), generate];
  } });
setUpReport({ saved, lost, join: (code, message) => begin(code, message) });

element('prepare').addEventListener('click', () => void begin(undefined, undefined, town || undefined, opponentChoice()));
element('generate').addEventListener('click', () => void another());
element('retry').addEventListener('click', () => retry?.());
element('more').addEventListener('click', () => { if (cursor) void loadGames(cursor); });
element('share').addEventListener('click', () => {
  const map = current ?? shared ?? (sharedCode ? { map_code: sharedCode } : undefined);
  if (map) void share(map);
});
element('tell-more').addEventListener('click', () => { if (current) void openReport(current); });
element('notice-close').addEventListener('click', () => { element('notice').hidden = true; });
element('still-playing').addEventListener('click', () => { dismiss(plays, 'still_playing'); renderPane(); });
element('did-not-play').addEventListener('click', () => { dismiss(plays, 'did_not_play'); renderPane(); });
element('remind-later').addEventListener('click', () => { dismiss(plays, 'remind_later'); renderPane(); });
for (const [id, erase] of [['remove-confirm', false], ['remove-erase', true]] as const)
  element(id).addEventListener('click', () => {
    removeDialog.close();
    if (removing) void removePlay(removing, erase);
  });
document.querySelectorAll('dialog [data-close]').forEach(closer =>
  closer.addEventListener('click', () => closer.closest('dialog')!.close()));
function codeError(text: string) {
  element('code-error').textContent = text;
  if (text) codeField.setAttribute('aria-invalid', 'true');
  else codeField.removeAttribute('aria-invalid');
}
element('open-map').addEventListener('click', () => {
  codeError('');
  element<HTMLDialogElement>('code-dialog').showModal();
  codeField.focus();
});
codeField.addEventListener('input', () => codeError(''));
element('code-form').addEventListener('submit', event => {
  event.preventDefault();
  const code = parseCode(codeField.value);
  if (code) location.assign(mapPath(code));
  else {
    codeError('A map code has 10 letters and digits, for example 7RMK4PG2HT.');
    codeField.focus();
  }
});

async function loadShared(code: string) {
  try {
    shared = await readMap(code);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not_found') shared = null;
    else retry = () => {
      retry = undefined;
      status.textContent = '';
      void loadShared(code).then(render);
    };
    status.textContent = explain(error);
  }
}

// The first visit gets a map without asking, once, and only while someone can see it.
function firstMap() {
  if (read('auto') || expired || plays.length || busy || /bot|crawl|spider|slurp|preview/i.test(navigator.userAgent)) return;
  if (document.visibilityState !== 'visible') {
    document.addEventListener('visibilitychange', firstMap, { once: true });
    return;
  }
  write('auto', true);
  void begin(undefined, undefined, undefined, opponentChoice()).then(play => {
    autoMade = play?.id;
  });
}

if (asked !== null && !sharedCode) status.textContent = 'This map link is not valid. Check the code or make a new map.';
render();
track('page_view', { source: sharedCode ? 'shared' : 'home', ...sharedCode ? { map_code: sharedCode } : {} });
const options = loadOptions();
ready = loadGames();
if (sharedCode) void loadShared(sharedCode).then(render);
void ready.then(async listed => {
  const available = await options;
  loaded = true;
  const downloaded = plays.find(play => play.downloaded_at);
  if (downloaded && read('revisited') !== pageSession) { // Once for each visit.
    write('revisited', pageSession);
    track('map_revisited', { map_code: downloaded.map_code, source: sharedCode ? 'shared' : 'home' });
  }
  render();
  // Collect a map whose answer was lost before the page was closed or reloaded.
  if (asked === null && unfinished()) {
    // The backend pins an accepted key to its original release, across release changes.
    void begin(undefined, 'Collecting the map you asked for…', unfinishedTown(), unfinishedOpponent());
  } else if (sharedCode && unfinished(sharedCode)) void begin(sharedCode);
  else if (asked === null && listed) firstMap();
  const hours = available?.reminder_hours ?? 3;
  chooseQuestion(plays, hours);
  render();
});
void options.then(render);
