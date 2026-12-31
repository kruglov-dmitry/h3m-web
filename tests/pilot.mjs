// Browser tests of the built pilot against an in-process mock of docs/valley-api.openapi.yaml.
// npm run build:pilot && npm run test:pilot [part of a test name]
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readdir, readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve('dist-pilot');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const codeForm = /^[A-HJ-NP-Z2-9]{10}$/;
const TOWNS = ['castle', 'rampart', 'tower', 'inferno', 'necropolis', 'dungeon', 'stronghold', 'fortress', 'conflux'];
const OPPONENT_CATEGORIES = ['base_development', 'starting_resources', 'starting_army', 'hero_development', 'timed_reinforcements'];
const OPPONENT_LEVELS = ['standard', 'enhanced', 'strong', 'very_strong'];
const strengths = levels => Object.fromEntries(OPPONENT_CATEGORIES.map((category, index) => [category, levels[index] ?? levels[0]]));
const OPPONENT = { categories: OPPONENT_CATEGORIES, levels: OPPONENT_LEVELS,
  presets: { standard: strengths(['standard']), challenging: strengths(['enhanced']), hard: strengths(['strong']) } };
const NAMES = ['The Forgotten Pass', 'Crown of Ashes', 'The Emerald Crossing', 'Gold beneath the Mountains', 'The Silent Ford'];
const KINDS = ['page_view', 'map_preview_viewed', 'town_selected', 'map_download_initiated', 'map_revisited', 'map_shared',
  'rating_prompt_shown', 'rating_prompt_dismissed'];
const SOURCES = ['home', 'shared', 'auto', 'history', 'prompt', 'after_download', 'report', 'still_playing', 'did_not_play',
  'remind_later', 'copy', 'native'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const hour = 3_600_000;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };

const text = max => value => typeof value === 'string' && value.length >= 1 && [...value].length <= max;
const whole = min => value => Number.isInteger(value) && value >= min && value <= 2147483647;
const one = (...values) => value => values.includes(value);
const many = (most, ...values) => value => Array.isArray(value) && value.length >= 1 && value.length <= most
  && new Set(value).size === value.length && value.every(item => values.includes(item));
const TOPICS = ['exploration', 'monsters', 'rewards', 'resources', 'layout', 'looks', 'enemy', 'choices'];
const answerRules = {
  outcome: one('won', 'lost', 'stopped', 'in_progress', 'load_failed', 'crashed'),
  enjoyment: value => typeof value === 'number' && value >= 1 && value <= 5 && Number.isInteger(value * 2),
  decision_or_reason: text(10_000), active_minutes: whole(0), game_day: whole(1), idle_turns: whole(0),
  interest_faded_day: whole(1), game_build: text(120), difficulty: text(40), mods: text(300), error_text: text(1000),
};
const answerRules2 = {
  ...answerRules, outcome: value => value === 'not_played' || answerRules.outcome(value),
  challenge: one('much_too_easy', 'too_easy', 'just_right', 'too_hard', 'much_too_hard'),
  liked: many(8, ...TOPICS), improve: many(8, ...TOPICS), play_again: one('yes', 'maybe', 'no'),
  shortages: many(7, 'gold', 'wood', 'ore', 'mercury', 'sulfur', 'crystal', 'gems'),
  first_contact_day: whole(1), first_capture_day: whole(1),
  guarded_places: text(2000), avoided_fights: text(2000), comment: text(10_000),
};
const validAnswers = answers => Boolean(answers) && typeof answers === 'object' && !Array.isArray(answers)
  && Object.entries(answers).every(([name, value]) => answerRules2[name]?.(value));

async function mock() {
  const state = { sessions: new Set(), maps: new Map(), plays: [], keys: new Map(), log: [], violations: [], events: [],
    faults: [], towns: [...TOWNS], reminderHours: 3, profileVersion: 15, preview: true, clock: Date.parse('2026-12-24T11:00:00Z') };
  const problem = (status, code, headers = {}) => ({ status, headers, json: { code, request_id: randomUUID() } });
  const mapInfo = code => {
    const { name, file_name, town, opponent } = state.maps.get(code);
    return { map_code: code, name, file_name, town, ...(opponent && { opponent }) };
  };
  const shown = play => ({ id: play.id, ...mapInfo(play.map_code), created_at: play.created_at,
    downloaded_at: play.downloaded_at, questionnaire_version: play.version, feedback_revision: play.feedback_revision,
    enjoyment: play.answers?.enjoyment ?? null, outcome: play.answers?.outcome ?? null });
  const feedback = play => ({ status: 200, json:
    { questionnaire_version: state.formVersion ?? play.version, revision: play.feedback_revision, answers: play.answers ?? null } });
  // old: a map from before maps had names and towns.
  state.addMap = (town, { old = false } = {}) => {
    const code = Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * 32)]).join('');
    const name = old ? `Valley ${code}` : `${NAMES[state.maps.size % NAMES.length]}${'ai'.repeat(state.maps.size / NAMES.length | 0)}`;
    state.maps.set(code, { name, file_name: old ? `Valley-${code}.h3m` : `${name}.h3m`, town: old ? null : town ?? null,
      bytes: Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.from(`synthetic ${code}`)]) });
    return code;
  };
  state.addPlay = (guest, map_code, more = {}) => {
    const play = { id: randomUUID(), guest, map_code, created_at: new Date(state.clock += 1000).toISOString(),
      downloaded_at: null, version: 2, feedback_revision: 0, hidden: false, ...more };
    state.plays.push(play);
    return play;
  };
  const store = (play, answers) => {
    play.answers = answers;
    play.feedback_revision++;
  };
  function takeEvents(guest, body) {
    const fine = body && same(Object.keys(body).sort(), ['events', 'session']) && uuid.test(body.session)
      && Array.isArray(body.events) && body.events.length >= 1 && body.events.length <= 20
      && body.events.every(event => uuid.test(event.id) && KINDS.includes(event.kind)
        && Object.keys(event).every(name => ['id', 'kind', 'map_code', 'town', 'source'].includes(name))
        && (!('map_code' in event) || codeForm.test(event.map_code)) && (!('town' in event) || TOWNS.includes(event.town))
        && (!('source' in event) || SOURCES.includes(event.source)));
    if (!fine) return false;
    for (const event of body.events)
      if (!state.events.some(other => other.id === event.id)) state.events.push({ ...event, session: body.session, guest });
    return true;
  }
  function answer(method, url, headers, body) {
    const path = url.pathname.slice(4);
    const violation = what => { state.violations.push(`${method} ${path}: ${what}`); return problem(422, 'invalid_input'); };
    const cookie = /(?:^|; )__Host-valley=([^;]+)/.exec(headers.cookie ?? '')?.[1];
    const guest = state.sessions.has(cookie) ? cookie : undefined;
    if (method !== 'GET') {
      if (headers['x-valley-request'] !== '1') return violation('write header');
      if (headers.origin !== state.origin) return violation('origin');
    }
    let match;
    if (path === '/session' && method === 'POST') {
      if (body !== undefined) return violation('body');
      if (guest) return { status: 204 };
      const id = randomUUID();
      state.sessions.add(id);
      return { status: 204, headers: { 'Set-Cookie': `__Host-valley=${id}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=8640000` } };
    }
    if (path === '/events' && method === 'POST') {
      if (headers['content-type'] !== 'application/json' || !takeEvents(guest, body)) return violation(`events ${JSON.stringify(body)}`);
      return { status: 204 };
    }
    if ((match = /^\/maps\/([^/]+)(\/download|\/preview)?$/.exec(path)) && method === 'GET') {
      const map = state.maps.get(match[1]);
      if (!map) return problem(404, 'not_found');
      if (!match[2]) return { status: 200, json: mapInfo(match[1]) };
      if (match[2] === '/preview') return state.preview
        ? { status: 200, bytes: PNG, headers: { 'Content-Type': 'image/png' } } : problem(404, 'not_found');
      const play = state.plays.find(item => item.guest === guest && item.map_code === match[1]);
      if (play) play.downloaded_at ??= new Date().toISOString();
      return { status: 200, bytes: map.bytes, headers: { 'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${map.file_name}"` } };
    }
    if (path === '/options' && method === 'GET')
      return { status: 200, json: { towns: state.towns, reminder_hours: state.reminderHours, profile_version: state.profileVersion, ...(state.opponent && { opponent: state.opponent }) } };
    if (!guest) return problem(401, 'session_required');
    if (path === '/plays' && method === 'GET') {
      if ([...url.searchParams.keys()].some(name => !['cursor', 'limit'].includes(name))) return violation('query');
      const from = Number(url.searchParams.get('cursor') ?? 0), limit = Number(url.searchParams.get('limit') ?? 20);
      const mine = state.plays.filter(play => play.guest === guest && !play.hidden).reverse();
      return { status: 200, json: { items: mine.slice(from, from + limit).map(shown),
        next_cursor: from + limit < mine.length ? String(from + limit) : null } };
    }
    if (path === '/plays' && method === 'POST') {
      const key = headers['idempotency-key'] ?? '';
      if (!uuid.test(key)) return violation('key');
      if (headers['content-type'] !== 'application/json' || !body || ('map_code' in body && Object.keys(body).length > 1) ||
          Object.keys(body).some(name => !['map_code', 'town', 'opponent'].includes(name)) || ('town' in body && !TOWNS.includes(body.town)))
        return violation('body');
      const slot = guest + key, before = state.keys.get(slot);
      if (before) {
        if (before.body !== JSON.stringify(body)) return problem(409, 'key_conflict');
        return state.plays.includes(before.play) ? { status: 200, json: shown(before.play) } : problem(409, 'deleted');
      }
      if (body.map_code && !state.maps.has(body.map_code)) return problem(404, 'not_found');
      if (body.town && !state.towns.includes(body.town)) return problem(409, 'town_unavailable');
      if (body.opponent && !state.opponent) return problem(409, 'opponent_unavailable');
      if (body.opponent) {
        const { preset, categories } = body.opponent;
        if (preset === 'custom' ? !categories || !same(Object.keys(categories).sort(), [...state.opponent.categories].sort())
          || Object.values(categories).some(level => !state.opponent.levels.includes(level))
          : !state.opponent.presets[preset] || categories !== undefined) return violation('opponent');
      }
      const old = body.map_code && state.plays.find(play => play.guest === guest && play.map_code === body.map_code);
      // A random town where the service offers the choice.
      const town = body.town ?? state.towns[state.plays.length % state.towns.length];
      const play = old || state.addPlay(guest, body.map_code ?? state.addMap(town));
      if (!body.map_code && state.opponent) {
        const requested = body.opponent ?? { preset: 'standard' };
        state.maps.get(play.map_code).opponent = { requested,
          resolved: requested.preset === 'custom' ? requested.categories : state.opponent.presets[requested.preset] };
      }
      play.hidden = false;
      state.keys.set(slot, { body: JSON.stringify(body), play });
      return { status: old ? 200 : 201, json: shown(play) };
    }
    if ((match = /^\/plays\/([^/]+)(\/feedback|\/hide)?$/.exec(path))) {
      const play = state.plays.find(item => item.id === match[1] && item.guest === guest);
      if (!play) return problem(404, 'not_found');
      if (!match[2] && method === 'DELETE') {
        state.plays.splice(state.plays.indexOf(play), 1);
        state.events = state.events.filter(event => event.guest !== guest || event.map_code !== play.map_code);
        return { status: 204 };
      }
      if (match[2] === '/hide' && method === 'POST') {
        if (body !== undefined) return violation('body');
        play.hidden = true;
        return { status: 204 };
      }
      if (match[2] !== '/feedback') return violation('unknown endpoint');
      if (method === 'GET') return feedback(play);
      if (method === 'PATCH') {
        const given = body?.answers && Object.keys(body.answers).length;
        if (!body || !same(Object.keys(body), ['answers']) || !(given >= 1 && given <= 25)) return violation('body');
        const merged = { ...play.answers, ...body.answers };
        for (const [name, value] of Object.entries(merged)) if (value === null) delete merged[name];
        if (!validAnswers(merged)) return violation(`answers ${JSON.stringify(merged)}`);
        play.version = 2;
        if (!same(merged, play.answers ?? {})) store(play, merged);
        return feedback(play);
      }
      if (method === 'PUT') {
        if (!body || !same(Object.keys(body).sort(), ['answers', 'base_revision', 'questionnaire_version'])) return violation('body');
        if (!validAnswers(body.answers) || (!Object.keys(body.answers).length && !play.answers))
          return violation(`answers ${JSON.stringify(body.answers)}`);
        if (body.questionnaire_version !== play.version && !(play.version === 1 && body.questionnaire_version === 2))
          return problem(409, 'version_conflict');
        if (same(body.answers, play.answers)) return feedback(play);
        if (body.base_revision !== play.feedback_revision) return problem(409, 'stale_revision');
        play.version = body.questionnaire_version;
        store(play, body.answers);
        return feedback(play);
      }
    }
    return violation('unknown endpoint');
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, state.origin);
    if (!url.pathname.startsWith('/api/')) {
      let file = resolve(dist, '.' + url.pathname);
      if (url.pathname === '/' || /^\/m\/[^/]+\/?$/.test(url.pathname)) file = resolve(dist, 'index.html');
      try {
        if (!file.startsWith(dist + sep)) throw new Error('outside');
        const bytes = await readFile(file);
        res.writeHead(200, { 'Content-Type': mime[extname(file)], 'Content-Security-Policy':
          "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" }).end(bytes);
      } catch { res.writeHead(404).end(); }
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : undefined;
    const entry = { method: req.method, path: url.pathname.slice(4), key: req.headers['idempotency-key'], body };
    state.log.push(entry);
    const at = state.faults.findIndex(fault => fault.method === req.method && fault.path.test(entry.path));
    const fault = at < 0 ? undefined : state.faults.splice(at, 1)[0];
    if (fault?.hold) await fault.hold;
    // before: answer instead of doing the work. lose: do the work, then cut the answer short.
    const out = fault?.before ? problem(...fault.before) : answer(req.method, url, req.headers, body);
    if (fault?.after) fault.after(state);
    if (fault?.lose) {
      // Cut inside the body. Chrome itself repeats a PUT or DELETE when the socket closes before any answer.
      res.writeHead(200, { 'Content-Length': '100' });
      res.write('{', () => req.socket.destroy());
      return;
    }
    res.writeHead(out.status, { 'Cache-Control': 'no-store', ...(out.json ? { 'Content-Type': 'application/json' } : {}), ...out.headers });
    res.end(out.bytes ?? (out.json ? JSON.stringify(out.json) : undefined));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  state.origin = `http://localhost:${server.address().port}`;
  state.close = () => { server.closeAllConnections(); return new Promise(done => server.close(done)); };
  state.count = (method, path) => state.log.filter(entry => entry.method === method && path.test(entry.path)).length;
  return state;
}

const PLAYS = /^\/plays$/, FEEDBACK = /feedback$/, EVENTS = /^\/events$/;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const mapStatus = (page, pattern) => page.getByRole('status', { name: 'Map status' }).filter({ hasText: pattern }).waitFor();
const reportStatus = (page, pattern) => page.getByRole('status', { name: 'Report status' }).filter({ hasText: pattern }).waitFor();
const notice = (page, pattern) => page.getByRole('status', { name: 'Notice' }).filter({ hasText: pattern }).waitFor();
const games = page => page.locator('#games > li');
// Less common actions of an adventure are behind its menu.
async function menu(page, name) {
  const item = games(page).filter({ has: page.locator('strong').getByText(name, { exact: true }) });
  if (!await item.locator('details.menu').evaluate(made => made.open)) await item.locator('details.menu > summary').click();
  return item;
}
async function act(page, action, name) {
  await (await menu(page, name)).getByRole('button', { name: `${action} ${name}`, exact: true }).click();
}
const field = (page, name) => page.getByLabel(name, { exact: true });
const pick = (page, group, name) => page.locator(`[data-field="${group}"]`).getByLabel(name, { exact: true }).check();
const star = (page, place, name) => page.locator(place).getByRole('button', { name, exact: true });
const note = (page, place) => page.locator(`${place} .star-note`);
const decision = page => field(page, 'A decision you remember, or why you stopped');
const posted = api => api.log.filter(entry => entry.method === 'POST' && entry.path === '/plays');

async function until(condition, what = 'condition') {
  for (const end = Date.now() + 8000; !await condition();) {
    assert.ok(Date.now() < end, `timed out: ${what}`);
    await new Promise(done => setTimeout(done, 20));
  }
}
const kinds = (api, kind) => api.events.filter(event => event.kind === kind);

const code = async page => (await page.locator('#current-code').innerText()).replace('Map #', '');
async function ready(page) {
  await page.locator('#adventure[data-state=ready]').waitFor();
  return code(page);
}
// The page's own first map, or the next one.
async function another(page, control = '#generate') {
  const before = await page.locator('#current-code').textContent();
  await page.locator(control).click();
  await page.locator('#current-code').filter({ hasNotText: before || 'nothing yet' }).waitFor();
  await page.locator('#progress').waitFor({ state: 'hidden' });
  return code(page);
}
async function download(page, link = page.locator('#download')) {
  const waiting = page.waitForEvent('download');
  await link.click();
  const file = await waiting;
  return { name: file.suggestedFilename(), sha: sha(await readFile(await file.path())) };
}
async function downloaded(page) {
  const map = await ready(page);
  await download(page);
  await page.locator('#after').waitFor();
  return map;
}
async function tell(page, control = page.locator('#tell-more')) {
  await control.click();
  await page.locator('#report-fields:enabled').waitFor();
}
async function openDetails(page) {
  for (const group of await page.locator('#report-form details:not([hidden])').all())
    if (!await group.evaluate(item => item.open)) await group.locator('summary').click();
}
async function save(page) {
  await button(page, 'Save answers').click();
  await reportStatus(page, 'Answers saved');
}
// A browser whose first map was downloaded some hours ago.
async function returning({ api, open }, ago = 5, more = {}) {
  const page = await open('/', more);
  const map = await downloaded(page);
  api.plays.at(-1).downloaded_at = new Date(Date.now() - ago * hour).toISOString();
  return { page, map, play: api.plays.at(-1) };
}
const asked = page => page.locator('#welcome');
async function reloaded(page) {
  await page.reload();
  await page.locator('#adventure:not([data-state=loading])').waitFor();
  await page.waitForLoadState('networkidle');
}

const tests = {
  async 'a first visitor gets a random map and downloads it'({ api, open, shot }) {
    const page = await open('/');
    const map = await ready(page);
    const { name, bytes } = api.maps.get(map);
    assert.deepEqual(posted(api).at(-1).body, {});
    assert.equal(await page.locator('#pane-title').innerText(), name);
    assert.deepEqual(await page.locator('#facts dd').allInnerTexts(), ['Medium', '1 vs AI', 'Castle', 'SoD / Complete']);
    await page.locator('#preview').waitFor();
    assert.equal(await page.locator('#preview-caption').isVisible(), false);
    assert.equal(await page.locator('#adventures').isVisible(), false, 'no list before the first download');
    assert.match(await page.locator('#preview').getAttribute('alt'), new RegExp(name));
    assert.equal(await button(page, 'Create a map').isVisible(), false);
    await shot(page, 'ready');
    const file = await download(page);
    assert.deepEqual(file, { name: `${name}.h3m`, sha: sha(bytes) });
    await page.locator('#adventure[data-state=downloaded]').waitFor();
    assert.equal(await page.locator('#pane-title').innerText(), name);
    assert.equal(await page.locator('#install').evaluate(item => item.open), true);
    assert.equal(await page.locator('#step-file').innerText(), `${name}.h3m`);
    assert.equal(await page.locator('#step-name').innerText(), name);
    assert.equal(await page.locator('#download').isVisible(), false);
    assert.equal(await page.locator('#welcome').isVisible(), false);
    assert.equal((await download(page, page.locator('#download-again'))).sha, sha(bytes));
    await shot(page, 'downloaded');
    await until(() => kinds(api, 'map_download_initiated').length === 2, 'download events');
    assert.deepEqual(kinds(api, 'map_download_initiated').map(event => [event.map_code, event.source]),
      [[map, 'auto'], [map, 'after_download']]);
    assert.deepEqual(kinds(api, 'page_view').map(event => event.source), ['home']);
    assert.deepEqual(kinds(api, 'map_preview_viewed').map(event => event.map_code), [map]);
    assert.equal(new Set(api.events.map(event => event.session)).size, 1);
    await reloaded(page); // Once per browser: no second map, and one preview event for each load.
    assert.equal(await page.locator('#install').evaluate(item => item.open), false, 'the steps opened once');
    await act(page, 'How to install', name);
    assert.match(await page.locator('#help-dialog').innerText(), new RegExp(`${name}\\.h3m`));
    await button(page, 'Got it').click();
    assert.equal(api.plays.length, 1);
    await until(() => kinds(api, 'map_revisited').length === 1, 'revisit');
    assert.equal(kinds(api, 'map_preview_viewed').length, 2);
  },
  async 'a first map that fails leaves a button'({ api, open }) {
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, before: [503, 'generation_failed'] });
    const page = await open('/');
    await mapStatus(page, 'did not work out');
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'error');
    assert.equal(await page.locator('#download').isVisible(), false);
    assert.equal(await page.locator('#preview-caption').isVisible(), false);
    await reloaded(page); // No second attempt by itself.
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'empty');
    assert.equal(api.plays.length, 0);
    await button(page, 'Create a map').click();
    await ready(page);
  },
  async 'a hidden page waits before making a map'({ api, open }) {
    const page = await open('/', { script: () => {
      let state = 'hidden';
      Object.defineProperty(document, 'visibilityState', { get: () => state });
      window.reveal = () => { state = 'visible'; document.dispatchEvent(new Event('visibilitychange')); };
    } });
    await page.waitForLoadState('networkidle');
    assert.equal(api.plays.length, 0);
    await page.evaluate(() => window.reveal());
    await ready(page);
  },
  async 'bots make no map'({ api, open }) {
    const page = await open('/', { script: () => Object.defineProperty(navigator, 'userAgent', { value: 'Googlebot/2.1' }) });
    await page.locator('#adventure[data-state=empty]').waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(api.count('POST', PLAYS), 0);
    assert.equal(api.sessions.size, 0);
  },
  async 'generator version follows the active profile'({ api, open }) {
    const page = await open('/');
    const version = page.locator('#generator-version');
    await version.waitFor();
    assert.match(await version.textContent(), /Generator v15$/);
    api.profileVersion = 12;
    await reloaded(page);
    assert.match(await version.textContent(), /Generator v12$/);
    api.profileVersion = undefined;
    await reloaded(page);
    assert.equal(await version.isVisible(), false);
  },
  async 'a chosen town is asked for and named'({ api, open, shot }) {
    const page = await open('/');
    await ready(page);
    const towns = page.locator('#towns button'), names = await towns.evaluateAll(all => all.map(item => [item.title, item.getAttribute('aria-label')]));
    assert.deepEqual(names.map(([title]) => title), ['Random', ...TOWNS.map(town => town[0].toUpperCase() + town.slice(1))]);
    assert.ok(names.every(([title, label]) => title === label));
    await until(() => page.locator('#towns img').evaluateAll(all => all.length === 9 && all.every(item => item.naturalWidth > 0)), 'portraits');
    assert.equal(await button(page, 'Random').getAttribute('aria-pressed'), 'true');
    await button(page, 'Rampart').focus(); // With the keyboard alone.
    await page.keyboard.press('Space');
    assert.equal(await button(page, 'Rampart').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#town-chosen').innerText(), 'Rampart');
    assert.equal(api.plays.length, 1, 'looking at towns makes no map');
    assert.equal(await page.locator('#current-town').innerText(), 'Castle', 'nor does it change the one on show');
    await shot(page, 'town-chooser');
    await another(page);
    assert.deepEqual(posted(api).at(-1).body, { town: 'rampart' });
    assert.equal(await page.locator('#current-town').innerText(), 'Rampart');
    await until(() => kinds(api, 'town_selected').length === 1, 'town event');
    assert.equal(kinds(api, 'town_selected')[0].town, 'rampart');
    await another(page); // The choice stays until it is changed.
    assert.deepEqual(posted(api).at(-1).body, { town: 'rampart' });
    await button(page, 'Random').click();
    await another(page);
    assert.deepEqual(posted(api).at(-1).body, {});
  },
  async 'AI strengths default to Standard and use all advertised presets'({ api, open }) {
    api.opponent = OPPONENT;
    const page = await open('/');
    await ready(page);
    const choice = field(page, 'AI strength for the next map');
    assert.equal(await choice.inputValue(), 'standard');
    assert.deepEqual(posted(api).at(-1).body, { opponent: { preset: 'standard' } });
    assert.equal(await page.locator('#current-opponent summary').innerText(), 'AI strength: Standard');
    for (const preset of ['challenging', 'hard', 'standard']) {
      await choice.selectOption(preset);
      assert.equal(await page.locator('#opponent-categories').isVisible(), false);
      await another(page);
      assert.deepEqual(posted(api).at(-1).body, { opponent: { preset } });
    }
  },
  async 'AI custom strengths are independent, accessible on mobile, and retained after reload'({ api, open, shot }) {
    api.opponent = OPPONENT;
    const page = await open('/', { quiet: true, size: { width: 360, height: 800 } });
    const choice = field(page, 'AI strength for the next map');
    await choice.selectOption('challenging');
    await choice.selectOption('custom');
    const labels = ['Base development', 'Starting resources', 'Starting army', 'Hero development', 'Timed reinforcements'];
    assert.deepEqual(await Promise.all(labels.map(name => field(page, name).inputValue())), Array(5).fill('enhanced'));
    const levels = ['strong', 'standard', 'very_strong', 'enhanced', 'strong'];
    for (const [index, name] of labels.entries()) await field(page, name).selectOption(levels[index]);
    await field(page, 'Starting army').focus();
    await page.keyboard.press('Tab');
    assert.equal(await field(page, 'Hero development').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await shot(page, 'opponent-custom-mobile');
    const requested = { preset: 'custom', categories: strengths(levels) };
    await button(page, 'Tower').click();
    await button(page, 'Create a map').click();
    await ready(page);
    assert.deepEqual(posted(api).at(-1).body, { town: 'tower', opponent: requested });
    await download(page);
    await reloaded(page);
    assert.equal(await choice.inputValue(), 'custom');
    assert.deepEqual(await Promise.all(labels.map(name => field(page, name).inputValue())), levels);
    await page.locator('#current-opponent summary').click();
    assert.match(await page.locator('#current-opponent').innerText(), /Starting army\s+Very strong/);
    assert.equal(await games(page).locator('.opponent-info summary').innerText(), 'AI strength: Custom');
    await games(page).locator('.opponent-info summary').click();
    assert.match(await games(page).locator('.opponent-info').innerText(), /Starting resources\s+Standard/);
    const map = await code(page);
    const shared = await open(`/m/${map}`, { fresh: true });
    await shared.locator('#current-opponent summary').waitFor();
    assert.equal(await shared.locator('#current-opponent summary').innerText(), 'AI strength: Custom');
    await download(shared);
    assert.deepEqual(posted(api).at(-1).body, { map_code: map });
  },
  async 'AI pending custom settings and idempotency key survive reload'({ api, open }) {
    api.opponent = OPPONENT;
    const page = await open('/', { quiet: true });
    await field(page, 'AI strength for the next map').selectOption('custom');
    await field(page, 'Starting resources').selectOption('very_strong');
    let release;
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, hold: new Promise(done => { release = done; }) });
    await button(page, 'Create a map').click();
    await until(() => api.count('POST', PLAYS) === 2);
    assert.equal(await field(page, 'AI strength for the next map').isDisabled(), true);
    await page.reload();
    release();
    await ready(page);
    assert.ok(posted(api).every(entry => same(entry.body, posted(api)[0].body)));
    assert.equal(new Set(posted(api).map(entry => entry.key)).size, 1);
    assert.equal(api.plays.length, 1);
    assert.equal(await field(page, 'Starting resources').inputValue(), 'very_strong');
  },
  async 'AI pending custom request is collected after a new release changes available levels'({ api, open }) {
    api.opponent = OPPONENT;
    const page = await open('/');
    await ready(page);
    await field(page, 'AI strength for the next map').selectOption('custom');
    await field(page, 'Hero development').selectOption('very_strong');
    let release;
    api.faults.push({ method: 'POST', path: PLAYS, lose: true, after: state => { state.opponent = { ...OPPONENT, levels: OPPONENT_LEVELS.filter(level => level !== 'very_strong') }; } },
      { method: 'POST', path: PLAYS, hold: new Promise(done => { release = done; }) });
    const started = posted(api).length;
    await page.locator('#generate').click();
    await until(() => posted(api).length >= started + 2);
    await page.reload();
    release();
    await until(() => posted(api).length >= started + 3);
    await ready(page);
    const retries = posted(api).slice(started);
    assert.equal(new Set(retries.map(entry => entry.key)).size, 1);
    assert.ok(retries.every(entry => same(entry.body, retries[0].body)));
    assert.equal(retries[0].body.opponent.categories.hero_development, 'very_strong');
    assert.equal(api.plays.length, 2);
    assert.equal(await page.locator('#opponent-choice').isVisible(), true);
    assert.equal(await field(page, 'AI strength for the next map').inputValue(), 'standard');
    assert.equal(await page.locator('#current-opponent summary').innerText(), 'AI strength: Custom');
  },
  async 'AI custom changes use a new key after a retryable failure'({ api, open }) {
    api.opponent = OPPONENT;
    const page = await open('/');
    await ready(page);
    await field(page, 'AI strength for the next map').selectOption('custom');
    await field(page, 'Starting resources').selectOption('enhanced');
    api.faults.push({ method: 'POST', path: PLAYS, before: [503, 'unavailable'] });
    await page.locator('#generate').click();
    await mapStatus(page, 'paused or busy');
    const before = posted(api).at(-1);
    await field(page, 'Starting resources').selectOption('strong');
    await another(page);
    const after = posted(api).at(-1);
    assert.notEqual(after.key, before.key);
    assert.equal(after.body.opponent.categories.starting_resources, 'strong');
  },
  async 'AI options disappear on legacy releases and custom preference is reset'({ api, open }) {
    api.opponent = OPPONENT;
    const page = await open('/', { quiet: true });
    const choice = field(page, 'AI strength for the next map');
    await choice.selectOption('custom');
    await field(page, 'Starting resources').selectOption('very_strong');
    api.opponent = undefined;
    await button(page, 'Create a map').click();
    await mapStatus(page, 'AI strength options changed');
    await page.locator('#opponent-choice').waitFor({ state: 'hidden' });
    await button(page, 'Create a map').click();
    await ready(page);
    assert.deepEqual(posted(api).at(-1).body, {});
    assert.equal(await page.locator('#current-opponent').isVisible(), false);
    api.opponent = OPPONENT;
    await reloaded(page);
    assert.equal(await choice.inputValue(), 'standard');
  },
  async 'a map from before names no town and no towns hide the choice'({ api, open }) {
    api.towns = [];
    const page = await open('/');
    await ready(page);
    assert.equal(await page.locator('#town-choice').isVisible(), false);
    assert.equal(await page.locator('#fact-town').isVisible(), false);
  },
  async 'works when the towns cannot be loaded'({ api, open }) {
    api.faults.push({ method: 'GET', path: /^\/options$/, before: [500, 'internal_error'] });
    const page = await open('/');
    await ready(page);
    assert.equal(await page.locator('#town-choice').isVisible(), false);
    assert.equal(await page.locator('#notice').isVisible(), false);
    assert.equal(await page.locator('#generator-version').isVisible(), false);
    assert.deepEqual(posted(api).at(-1).body, {});
  },
  async 'a town that cannot be chosen any more'({ api, open }) {
    const page = await open('/', { quiet: true });
    await button(page, 'Conflux').click();
    api.towns = TOWNS.slice(0, 8);
    await button(page, 'Create a map').click();
    await mapStatus(page, 'This town cannot be chosen right now. Take another one or Random.');
    await button(page, 'Conflux').waitFor({ state: 'detached' });
    assert.equal(await button(page, 'Random').getAttribute('aria-pressed'), 'true');
    assert.equal(api.plays.length, 0);
    await button(page, 'Create a map').click();
    await ready(page);
  },
  async 'a retry after a reload asks for the same town'({ api, open }) {
    const page = await open('/', { quiet: true });
    await button(page, 'Tower').click();
    let release;
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, hold: new Promise(done => { release = done; }) });
    await button(page, 'Create a map').click();
    await until(() => api.count('POST', PLAYS) === 2);
    assert.equal(await button(page, 'Tower').isDisabled(), true);
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'loading');
    await page.reload();
    release();
    await ready(page);
    assert.ok(posted(api).every(entry => entry.body.town === 'tower'));
    assert.equal(new Set(posted(api).map(entry => entry.key)).size, 1);
    assert.equal(api.plays.length, 1);
    assert.equal(await button(page, 'Tower').getAttribute('aria-pressed'), 'true');
  },
  async 'another town gets a new key'({ api, open }) {
    const page = await open('/');
    await ready(page);
    await button(page, 'Dungeon').click();
    api.faults.push({ method: 'POST', path: PLAYS, before: [503, 'unavailable'] });
    await page.locator('#generate').click();
    await mapStatus(page, 'paused or busy');
    const first = posted(api).at(-1).key; // The key stays open after one such answer.
    await button(page, 'Fortress').click();
    await another(page);
    assert.notEqual(posted(api).at(-1).key, first);
    assert.equal(await page.locator('#current-town').innerText(), 'Fortress');
  },
  async 'several maps before a download'({ api, open }) {
    const page = await open('/');
    const first = await ready(page);
    const second = await another(page), third = await another(page);
    assert.equal(new Set([first, second, third]).size, 3);
    assert.equal(await games(page).count(), 0);
    assert.equal(await page.locator('#adventures').isVisible(), false);
    await download(page);
    await games(page).first().waitFor();
    assert.match(await games(page).textContent(), new RegExp(`Map #${third}`));
    assert.equal(await games(page).count(), 1);
    const name = api.maps.get(third).name;
    assert.equal((await download(page, page.getByRole('link', { name: `Download ${name} again`, exact: true }))).name, `${name}.h3m`);
    await until(() => kinds(api, 'map_download_initiated').some(event => event.source === 'history'));
  },
  async 'a refresh keeps the map'({ api, open }) {
    const page = await open('/');
    await ready(page);
    const map = await another(page);
    await reloaded(page);
    assert.equal(await code(page), map);
    // Not only the newest one: the map opened last stays.
    const first = api.plays[0].map_code;
    await page.goto(`${api.origin}/m/${first}`);
    await ready(page);
    await page.goto(api.origin);
    await ready(page);
    assert.equal(await code(page), map);
    await page.evaluate(id => localStorage.setItem('valley-pilot:current', JSON.stringify(id)), api.plays[0].id);
    await reloaded(page);
    assert.equal(await code(page), first);
    assert.equal(api.plays.length, 2);
  },
  async 'open a map by its code, typed in any form'({ api, open }) {
    const page = await open('/', { quiet: true });
    const map = api.addMap('tower'), low = map.toLowerCase();
    await page.locator('#adventure[data-state=empty]').waitFor();
    await button(page, 'Open map').first().click();
    const dialog = page.locator('#code-dialog');
    await field(page, 'Map code').fill('nope');
    await dialog.getByRole('button', { name: 'Open map', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '10 letters' }).waitFor();
    assert.equal(await field(page, 'Map code').getAttribute('aria-invalid'), 'true');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    for (const typed of [low, `Valley ${low}`, `#${low}`, `Map #${map}`, ` ${api.origin}/m/${low} `, `https://x.example/?m=${map}`]) {
      await page.goto(api.origin);
      await page.locator('#open-map').click();
      await field(page, 'Map code').fill(typed);
      await page.keyboard.press('Enter');
      await page.waitForURL(`**/m/${map}`);
    }
    assert.equal(api.plays.length, 0);
  },
  async 'a shared link shows exactly that map, and one click joins and downloads'({ api, open, shot }) {
    const map = api.addMap('necropolis'), { name, bytes } = api.maps.get(map);
    api.addMap('castle');
    const page = await open(`/m/${map}`);
    await page.locator('#pane-title').filter({ hasText: name }).waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'shared');
    assert.equal(await code(page), map);
    assert.equal(await page.title(), `${name} · H3M Forge`);
    assert.equal(await page.locator('#current-town').innerText(), 'Necropolis');
    assert.equal(await page.locator('#preview').getAttribute('src'), `/api/maps/${map}/preview`);
    assert.equal(api.sessions.size, 0);
    assert.equal(api.count('POST', PLAYS), 0);
    await shot(page, 'shared');
    assert.deepEqual(await download(page), { name: `${name}.h3m`, sha: sha(bytes) });
    await page.locator('#adventure[data-state=downloaded]').waitFor();
    assert.equal(api.plays.length, 1);
    assert.ok(api.plays[0].downloaded_at, 'the download counts as this guest’s');
    assert.equal(await games(page).count(), 1);
    await until(() => kinds(api, 'map_download_initiated').length === 1);
    assert.equal(kinds(api, 'map_download_initiated')[0].source, 'shared');
    assert.equal(kinds(api, 'page_view')[0].map_code, map);
    await reloaded(page); // Now it is in this browser's list.
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'downloaded');
    assert.equal(api.plays.length, 1);
    await another(page); // Moving on leaves the link.
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await page.title(), 'H3M Forge — Heroes III Random Map Generator');
  },
  async 'a shared map is still offered when joining fails'({ api, open }) {
    const map = api.addMap('castle');
    const page = await open(`/m/${map}`);
    await page.locator('#pane-title').filter({ hasText: api.maps.get(map).name }).waitFor();
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, before: [503, 'unavailable'] });
    assert.equal((await download(page)).sha, sha(api.maps.get(map).bytes));
    await mapStatus(page, 'paused or busy');
    assert.equal(api.plays.length, 0);
    assert.equal(await page.locator('#adventure').getAttribute('data-state'), 'shared');
    await button(page, 'Try again').click();
    await ready(page);
    assert.equal(api.plays.length, 1);
  },
  async 'bad and unknown map links'({ api, open }) {
    const page = await open('/m/not-a-code');
    await mapStatus(page, 'not valid');
    await page.goto(`${api.origin}/m/AAAAAAAAAA`);
    await mapStatus(page, 'could not be found');
    await page.locator('#adventure[data-state=empty]').waitFor();
    assert.equal(await page.locator('#prepare').isVisible(), true);
    assert.equal(await page.title(), 'H3M Forge — Heroes III Random Map Generator');
    assert.equal(await page.locator('#download').isVisible(), false);
    assert.equal(api.plays.length, 0);
  },
  async 'no picture leaves the fog, and says so'({ api, open }) {
    api.preview = false;
    const page = await open('/');
    await ready(page);
    await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#preview').isVisible(), false);
    assert.equal(await page.locator('#preview-caption').innerText(), 'There is no picture of this map');
    assert.equal(kinds(api, 'map_preview_viewed').length, 0);
  },
  async 'a returning player is asked about the last download'({ api, open, shot }) {
    const { page, map, play } = await returning({ api, open });
    await reloaded(page);
    await asked(page).waitFor();
    assert.equal(await page.locator('#welcome-question').innerText(), `How was ${api.maps.get(map).name}?`);
    assert.match(await page.locator('#welcome-meta').innerText(), /^Downloaded (yesterday|\d days ago|today) · [A-Z][a-z]+ · Medium$/);
    assert.equal(await page.locator('#after-stars .star').count(), 0, 'one question is enough');
    await shot(page, 'welcome');
    await until(() => kinds(api, 'rating_prompt_shown').length === 1 && kinds(api, 'map_revisited').length === 1);
    await star(page, '#welcome', 'Very good').click();
    await page.locator('#report-fields:enabled').waitFor();
    assert.match(await page.locator('#report-state').innerText(), new RegExp(api.maps.get(map).name));
    assert.equal(await page.locator('#report-stars .star.on').count(), 4);
    assert.match(await page.locator('#report-state').innerText(), /Your rating is saved/);
    await note(page, '#welcome').filter({ hasText: 'Thank you!' }).waitFor();
    assert.deepEqual(play.answers, { enjoyment: 4 });
    assert.equal(await page.locator('#welcome-actions').isVisible(), false);
    await shot(page, 'welcome-rated');
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false);
  },
  async 'no question right after a download, or about undownloaded and finished maps'({ api, open }) {
    const page = await open('/');
    await ready(page);
    await another(page);
    await download(page);
    await page.locator('#after').waitFor();
    assert.equal(await asked(page).isVisible(), false);
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false, 'too soon');
    const [waiting, play] = api.plays;
    waiting.created_at = new Date(Date.now() - 100 * hour).toISOString();
    for (const answers of [{ enjoyment: 2 }, { outcome: 'not_played' }, { outcome: 'load_failed' }]) {
      Object.assign(play, { answers, downloaded_at: new Date(Date.now() - 5 * hour).toISOString() });
      await reloaded(page);
      assert.equal(await asked(page).isVisible(), false, JSON.stringify(answers));
    }
    api.reminderHours = 0;
    Object.assign(play, { answers: undefined, downloaded_at: new Date().toISOString() });
    await reloaded(page);
    await asked(page).waitFor();
  },
  async 'an unfinished adventure waits two days'({ api, open }) {
    const { page, play } = await returning({ api, open });
    await reloaded(page);
    await button(page, 'Still playing').click();
    await until(() => play.answers?.outcome === 'in_progress', 'outcome saved');
    assert.equal(await asked(page).isVisible(), false);
    await mapStatus(page, 'ask again');
    await until(() => kinds(api, 'rating_prompt_dismissed').some(event => event.source === 'still_playing'), 'event');
    await page.clock.install();
    await page.clock.setSystemTime(Date.now() + 47 * hour);
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false);
    await page.clock.setSystemTime(Date.now() + 49 * hour);
    await reloaded(page);
    await asked(page).waitFor();
  },
  async 'dismissal ends the question or delays it a day'({ api, open }) {
    const { page, play } = await returning({ api, open });
    await reloaded(page);
    await button(page, 'Remind me later').click();
    assert.equal(await asked(page).isVisible(), false);
    assert.equal(play.answers, undefined);
    await until(() => kinds(api, 'rating_prompt_dismissed').length === 1, 'event');
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false);
    await page.clock.install();
    await page.clock.setSystemTime(Date.now() + 25 * hour);
    await reloaded(page);
    await button(page, 'Didn’t play').click();
    await until(() => play.answers?.outcome === 'not_played', 'outcome saved');
    await until(() => kinds(api, 'rating_prompt_dismissed').length === 2, 'event');
    await page.clock.setSystemTime(Date.now() + 500 * hour);
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false);
    assert.deepEqual(kinds(api, 'rating_prompt_dismissed').map(event => event.source), ['remind_later', 'did_not_play']);
  },
  async 'a question is shown in five visits at most'({ api, open }) {
    const { page } = await returning({ api, open });
    for (let visit = 0; visit < 6; ++visit) {
      await page.evaluate(() => sessionStorage.clear()); // A new tab.
      await reloaded(page);
      assert.equal(await asked(page).isVisible(), visit < 5, `visit ${visit + 1}`);
    }
  },
  async 'one click or key rates a map'({ api, open, shot }) {
    const page = await open('/');
    await downloaded(page);
    const group = page.locator('#after-stars .stars');
    assert.deepEqual(await group.locator('.star').evaluateAll(stars => stars.map(item => item.getAttribute('aria-label'))),
      ['Poor', 'Disappointing', 'Good', 'Very good', 'Excellent']);
    await star(page, '#after-stars', 'Poor').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await star(page, '#after-stars', 'Disappointing').evaluate(item => item === document.activeElement), true);
    assert.equal(api.count('PATCH', FEEDBACK), 0, 'arrows only move');
    await page.keyboard.press('Enter');
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    assert.deepEqual(api.plays[0].answers, { enjoyment: 2 });
    assert.deepEqual(api.log.filter(entry => entry.method === 'PATCH').map(entry => entry.body), [{ answers: { enjoyment: 2 } }]);
    assert.equal(await group.locator('.star.on').count(), 2);
    await page.locator('#report-fields:enabled').waitFor();
    assert.equal(await page.locator('#report-title').evaluate(item => item === document.activeElement), true);
    assert.equal(await page.locator('#report-stars .star.on').count(), 2);
    await button(page, 'Close report').click();
    assert.equal(await page.locator('#report').isVisible(), false);
    assert.equal(await star(page, '#after-stars', 'Disappointing').evaluate(item => item === document.activeElement), true);
    assert.match(await games(page).innerText(), /Rated 2 of 5/);
    assert.equal(await games(page).locator('.star[aria-pressed=true]').getAttribute('aria-label'), 'Disappointing');
    await shot(page, 'rated');
  },
  async 'a changed rating, the latest one winning'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    let release;
    api.faults.push({ method: 'PATCH', path: FEEDBACK, hold: new Promise(done => { release = done; }) });
    await star(page, '#after-stars', 'Good').click();
    await until(() => api.count('PATCH', FEEDBACK) === 1);
    assert.equal(await page.locator('#after-stars .stars').getAttribute('aria-busy'), 'true');
    assert.equal(await page.locator('#report').isVisible(), true);
    assert.equal(await page.locator('#report-stars .star.on').count(), 3);
    assert.equal(await button(page, 'Save answers').isEnabled(), false);
    for (const name of ['Poor', 'Excellent']) await star(page, '#after-stars', name).click();
    assert.equal(api.count('PATCH', FEEDBACK), 1);
    release();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    assert.equal(api.plays[0].answers.enjoyment, 5);
    assert.equal(api.count('PATCH', FEEDBACK), 2);
    await button(page, 'Close report').click();
    await star(page, '#games', 'Good').click();
    await page.locator('#report-fields:enabled').waitFor();
    await until(() => api.plays[0].answers.enjoyment === 3);
    assert.equal(await page.locator('#report-stars .star.on').count(), 3);
    await pick(page, 'challenge', 'Just right');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { enjoyment: 3, challenge: 'just_right' });
    await page.locator('#after-stars .star[aria-pressed=true][aria-label=Good]').waitFor();
    await reloaded(page);
    assert.match(await games(page).innerText(), /Rated 3 of 5, good/);
  },
  async 'double clicks make one rating'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await star(page, '#after-stars', 'Very good').evaluate(item => { item.click(); item.click(); item.click(); });
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    assert.equal(api.count('PATCH', FEEDBACK), 1);
    api.plays[0].answers.enjoyment = 1; // From another tab.
    await star(page, '#after-stars', 'Very good').click();
    await until(() => api.plays[0].answers.enjoyment === 4);
    await star(page, '#after-stars', 'Very good').click(); // A repeat changes nothing.
    await until(() => api.count('PATCH', FEEDBACK) === 3);
    assert.equal(api.plays[0].feedback_revision, 2);
  },
  async 'another adventure after rating'({ api, open }) {
    const page = await open('/');
    const map = await downloaded(page);
    await star(page, '#after-stars', 'Excellent').click();
    const generate = page.locator('#after-stars').getByRole('button', { name: 'Generate new map', exact: true });
    await generate.waitFor();
    assert.equal(await generate.getAttribute('title'), 'Generate a fresh random map using your selected settings.');
    assert.equal(await generate.getAttribute('aria-describedby'), 'generate-description');
    assert.equal(await page.locator('#generate').isVisible(), false);
    await tell(page, page.locator('#after-stars').getByRole('button', { name: 'Tell us more' }));
    assert.equal(await page.locator('#report-stars .star.on').count(), 5);
    await button(page, 'Close').click();
    await button(page, 'Generate new map').click();
    await page.locator('#adventure[data-state=ready]').waitFor();
    assert.notEqual(await code(page), map);
    assert.equal(api.plays.length, 2);
  },
  async 'a failed rating is kept and tried again'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    api.faults.push({ method: 'PATCH', path: FEEDBACK, before: [503, 'unavailable'] });
    await star(page, '#after-stars', 'Good').click();
    await note(page, '#after-stars').filter({ hasText: 'not saved' }).waitFor();
    assert.equal(await page.locator('#after-stars .star.on').count(), 3);
    await page.locator('#after-stars').getByRole('button', { name: /^Try again/ }).click();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    assert.equal(api.plays[0].answers.enjoyment, 3);
    api.faults.push({ method: 'PATCH', path: FEEDBACK, lose: true });
    await star(page, '#after-stars', 'Excellent').click();
    await note(page, '#after-stars').filter({ hasText: 'not saved' }).waitFor();
    api.plays[0].answers.enjoyment = 3;
    await reloaded(page); // Sent again on the next visit.
    await until(() => api.plays[0].answers.enjoyment === 5);
    assert.match(await games(page).innerText(), /Rated 5 of 5/);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.includes('answers:'))), false);
  },
  async 'a one-click answer survives an open form'({ api, open }) {
    const { page, play } = await returning({ api, open });
    await reloaded(page);
    await asked(page).waitFor();
    await act(page, 'Tell us more about', api.maps.get(play.map_code).name);
    await page.locator('#report-fields:enabled').waitFor();
    await field(page, 'Anything else you would like to tell us?').fill('Later');
    await button(page, 'Didn’t play').click();
    await until(() => play.answers?.outcome === 'not_played');
    await save(page);
    assert.deepEqual(play.answers, { outcome: 'not_played', comment: 'Later' });
    await reloaded(page);
    assert.equal(await asked(page).isVisible(), false);
    await tell(page);
    await field(page, 'Anything else you would like to tell us?').fill('Later still');
    await save(page);
    assert.equal(play.answers.outcome, 'not_played');
  },
  async 'an answer that was not sent ends the question too'({ api, open }) {
    const { page, play } = await returning({ api, open });
    await reloaded(page);
    api.faults.push({ method: 'PATCH', path: FEEDBACK, before: [503, 'unavailable'] });
    await button(page, 'Didn’t play').click();
    await mapStatus(page, 'Not saved');
    await reloaded(page);
    await until(() => play.answers?.outcome === 'not_played');
    assert.equal(await asked(page).isVisible(), false);
  },
  async 'a failed change of the rating leaves every action, and says so once'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await star(page, '#after-stars', 'Good').click();
    await page.locator('#after-stars').getByRole('button', { name: 'Generate new map', exact: true }).waitFor();
    api.faults.push({ method: 'PATCH', path: FEEDBACK, before: [503, 'unavailable'] });
    await star(page, '#after-stars', 'Excellent').click();
    await note(page, '#after-stars').filter({ hasText: 'not saved' }).waitFor();
    assert.equal(await page.locator('#generate').isVisible(), true);
    assert.equal(await page.locator('#tell-more').isVisible(), true);
    assert.equal(await page.locator('.star-note[aria-live=polite]').count(), 1);
    assert.doesNotMatch(await page.locator('#status').innerText(), /Not saved/);
  },
  async 'the keyboard keeps its place'({ api, open }) {
    const { page } = await returning({ api, open });
    const focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName);
    await reloaded(page);
    await button(page, 'Remind me later').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focus(), 'pane-title');
    const link = games(page).locator('a[download]').first();
    const label = await link.getAttribute('aria-label');
    await link.focus();
    const file = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    await file;
    await page.waitForTimeout(100);
    assert.equal(await focus(), label);
    const summary = games(page).locator('details.menu > summary');
    const opener = await summary.getAttribute('aria-label');
    await summary.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.equal(await focus(), opener);
    assert.equal(await games(page).getByRole('button', { name: /^Tell us more/ }).isVisible(), false);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('#report-fields:enabled').waitFor();
    await button(page, 'Close').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focus(), opener);
    const before = await page.locator('#current-code').textContent();
    await page.locator('#generate').focus();
    await page.keyboard.press('Enter');
    await page.locator('#current-code').filter({ hasNotText: before }).waitFor();
    await page.locator('#progress').waitFor({ state: 'hidden' });
    assert.equal(await focus(), 'generate');
    await summary.click();
    await games(page).getByRole('button', { name: /^Remove/ }).focus();
    await page.keyboard.press('Enter');
    await button(page, 'Keep it').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focus(), opener);
    await page.keyboard.press('Enter');
    await games(page).getByRole('button', { name: /^Remove/ }).focus();
    await page.keyboard.press('Enter');
    await button(page, 'Remove from my list').focus();
    await page.keyboard.press('Enter');
    await mapStatus(page, 'was removed');
    assert.equal(await page.locator('#adventures').isVisible(), false);
    assert.equal(await focus(), 'pane-title');
  },
  async 'two browsers rate one shared map independently'({ api, open }) {
    const first = await open('/');
    const map = await downloaded(first);
    const second = await open(`/m/${map}`, { fresh: true });
    await second.locator('#pane-title').filter({ hasText: api.maps.get(map).name }).waitFor();
    await download(second);
    await second.locator('#after').waitFor();
    for (const [page, name] of [[first, 'Excellent'], [second, 'Poor']]) {
      await star(page, '#after-stars', name).click();
      await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    }
    assert.equal(api.maps.size, 1);
    assert.deepEqual(api.plays.map(play => play.answers), [{ enjoyment: 5 }, { enjoyment: 1 }]);
  },
  async 'a few details, saved with the rating and what the page does not show'({ api, open, shot }) {
    const page = await open('/');
    await downloaded(page);
    await star(page, '#after-stars', 'Good').click();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    api.plays[0].answers.later_field = 'kept';
    // The mock's rules know no such field, as an older page would not.
    answerRules2.later_field = text(10);
    await tell(page, page.locator('#after-stars').getByRole('button', { name: 'Tell us more' }));
    await pick(page, 'challenge', 'Just right');
    await openDetails(page);
    await pick(page, 'liked', 'Exploration');
    await pick(page, 'liked', 'Rewards');
    await pick(page, 'shortages', 'Wood');
    await field(page, 'Turns with nothing to do').fill('0');
    await shot(page, 'report');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { enjoyment: 3, later_field: 'kept', challenge: 'just_right',
      liked: ['exploration', 'rewards'], shortages: ['wood'], idle_turns: 0 });
    await star(page, '#report-stars', 'Excellent').click();
    await until(() => api.plays[0].answers.enjoyment === 5);
    await field(page, 'Anything else you would like to tell us?').fill('  Lovely  ');
    await save(page); // The rating given meanwhile does not make this a conflict.
    assert.equal(api.plays[0].answers.comment, 'Lovely');
    assert.equal(api.plays[0].answers.enjoyment, 5);
    await reloaded(page);
    await tell(page);
    assert.equal(await page.locator('[data-field=liked] input:checked').count(), 2);
    for (const name of ['Exploration', 'Rewards']) await page.locator('[data-field=liked]').getByLabel(name).uncheck();
    await save(page);
    assert.equal('liked' in api.plays[0].answers, false);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.includes('draft'))), false);
  },
  async 'long notes are never cut'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await openDetails(page);
    const paste = async text => { // Like a paste, a maxlength would cut it. Tests share one clipboard.
      await decision(page).fill('');
      await decision(page).focus();
      await page.keyboard.insertText(text);
      assert.equal(await decision(page).inputValue(), text);
    };
    const days = `${'Day 11: Ogres, close fight. '.repeat(90)}The end`;
    await paste(days);
    await save(page);
    assert.equal(api.plays[0].answers.decision_or_reason, days);
    const sent = api.count('PUT', FEEDBACK), tooLong = `${'x'.repeat(10_000)}!`;
    await paste(tooLong);
    await button(page, 'Save answers').click();
    await reportStatus(page, 'too long by 1 character, at most 10,000 fit');
    assert.equal(await decision(page).inputValue(), tooLong);
    assert.equal(api.count('PUT', FEEDBACK), sent);
    await paste('x'.repeat(10_000));
    await save(page);
    assert.equal(api.plays[0].answers.decision_or_reason.length, 10_000);
  },
  async 'form checks, and a map that did not load'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await button(page, 'Save answers').click();
    await reportStatus(page, 'Answer any question first');
    await openDetails(page);
    for (const bad of ['0', '-1', '2.5', 'ten', '2147483648']) {
      await field(page, 'Last game day').fill(bad);
      await button(page, 'Save answers').click();
      await reportStatus(page, 'Last game day: enter a whole number');
    }
    assert.equal(api.count('PUT', FEEDBACK), 0);
    await field(page, 'Last game day').fill('3');
    await pick(page, 'outcome', 'The map did not load');
    assert.equal(await field(page, 'Last game day').isVisible(), false);
    assert.equal(await page.locator('[data-field=challenge]').isVisible(), false);
    await field(page, 'Error message').fill('Could not load the scenario');
    await field(page, 'Game version').fill('Complete');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { outcome: 'load_failed', error_text: 'Could not load the scenario', game_build: 'Complete' });
  },
  async 'unsaved answers are private until acknowledged and warn on close'({ api, open, shot }) {
    const page = await open('/', { size: { width: 390, height: 844 } });
    const map = await downloaded(page);
    await tell(page);
    await openDetails(page);
    await decision(page).fill('Synthetic draft');
    await reportStatus(page, 'Unsaved answers — save to submit your feedback');
    assert.match(await page.locator('#report-state').innerText(), /Unsaved answers/);
    await shot(page, 'feedback-unsaved-mobile');
    assert.equal(api.count('PUT', FEEDBACK), 0);
    assert.equal(api.plays[0].answers ?? null, null);
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    const other = await open('/m/' + map, { fresh: true });
    await other.locator('#pane-title').filter({ hasText: api.maps.get(map).name }).waitFor();
    await download(other);
    await other.locator('#after').waitFor();
    await tell(other);
    await openDetails(other);
    assert.equal(await decision(other).inputValue(), '');
    assert.equal(api.plays.length, 2);
    page.once('dialog', async dialog => {
      assert.equal(dialog.type(), 'confirm');
      await dialog.dismiss();
    });
    await button(page, 'Close report').click();
    assert.equal(await decision(page).inputValue(), 'Synthetic draft');
    page.once('dialog', dialog => dialog.accept());
    await button(page, 'Close report').click();
    await tell(page);
    await reportStatus(page, 'restored');
    api.faults.push({ method: 'PUT', path: FEEDBACK, before: [503, 'unavailable'] });
    await button(page, 'Save answers').click();
    await reportStatus(page, 'Not saved');
    await shot(page, 'feedback-error-mobile');
    assert.equal(await decision(page).inputValue(), 'Synthetic draft');
    await save(page);
    await shot(page, 'feedback-saved-mobile');
    assert.equal(api.plays[0].answers.decision_or_reason, 'Synthetic draft');
    assert.equal(api.plays[0].feedback_revision, 1);
    assert.equal(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    await button(page, 'Close report').click();
    await tell(page);
    assert.match(await page.locator('#report-state').innerText(), /Your answers are saved/);
    await openDetails(page);
    await decision(page).fill('Changed');
    await reportStatus(page, 'Unsaved answers');
    await decision(page).fill('Synthetic draft');
    assert.match(await page.locator('#report-state').innerText(), /Your answers are saved/);
    await button(page, 'Close report').click();
    assert.equal(await page.locator('#report').isVisible(), false);
  },
  async 'unsaved edits during a save survive its older response'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await openDetails(page);
    await decision(page).fill('First snapshot');
    let release;
    api.faults.push({ method: 'PUT', path: FEEDBACK, hold: new Promise(done => { release = done; }) });
    await button(page, 'Save answers').click();
    await until(() => api.count('PUT', FEEDBACK) === 1);
    await reportStatus(page, 'Saving');
    await decision(page).fill('Second snapshot');
    release();
    await page.locator('#save:enabled').waitFor();
    await reportStatus(page, 'Unsaved answers');
    assert.equal(api.plays[0].answers.decision_or_reason, 'First snapshot');
    assert.equal(await decision(page).inputValue(), 'Second snapshot');
    await reloaded(page);
    await tell(page);
    await reportStatus(page, 'restored');
    assert.equal(await decision(page).inputValue(), 'Second snapshot');
    await save(page);
    assert.equal(api.plays[0].answers.decision_or_reason, 'Second snapshot');
    assert.equal(api.plays[0].feedback_revision, 2);
  },
  async 'unsaved edits survive closing and reopening during a save'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await openDetails(page);
    await decision(page).fill('Sent snapshot');
    let release;
    api.faults.push({ method: 'PUT', path: FEEDBACK, hold: new Promise(done => { release = done; }) });
    await button(page, 'Save answers').click();
    await until(() => api.count('PUT', FEEDBACK) === 1);
    await decision(page).fill('Kept after close');
    page.once('dialog', dialog => dialog.accept());
    await button(page, 'Close report').click();
    await page.locator('#tell-more').click();
    release();
    await page.locator('#report-fields:enabled').waitFor();
    await reportStatus(page, 'restored');
    assert.equal(await decision(page).inputValue(), 'Kept after close');
    assert.equal(api.plays[0].answers.decision_or_reason, 'Sent snapshot');
    await save(page);
    assert.equal(api.plays[0].answers.decision_or_reason, 'Kept after close');
    assert.equal(api.plays[0].feedback_revision, 2);
  },
  async 'unsaved detailed edits survive a newer rating response'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await openDetails(page);
    await decision(page).fill('Before new rating');
    let release, acknowledged;
    const hold = new Promise(done => { release = done; });
    const received = new Promise(done => { acknowledged = done; });
    await page.route('**/api/plays/*/feedback', async route => {
      if (route.request().method() !== 'PUT' || api.count('PUT', FEEDBACK) > 0) return route.continue();
      const response = await route.fetch();
      acknowledged();
      await hold;
      await route.fulfill({ response });
    });
    await button(page, 'Save answers').click();
    await received;
    await decision(page).fill('After new rating');
    await star(page, '#report-stars', 'Excellent').click();
    await until(() => api.plays[0].feedback_revision === 2);
    await note(page, '#report-stars').filter({ hasText: 'Thank you!' }).waitFor();
    release();
    await page.locator('#save:enabled').waitFor();
    await reportStatus(page, 'Unsaved answers');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { decision_or_reason: 'After new rating', enjoyment: 5 });
    assert.equal(api.plays[0].feedback_revision, 3);
  },
  async 'an unsaved change survives a reload'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await pick(page, 'outcome', 'Still playing');
    await save(page);
    await pick(page, 'outcome', 'Won');
    await openDetails(page);
    await field(page, 'Last game day').fill('44');
    await reloaded(page);
    await tell(page);
    await reportStatus(page, 'restored');
    assert.equal(await field(page, 'Last game day').inputValue(), '44');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { outcome: 'won', game_day: 44 });
    assert.equal(api.plays[0].feedback_revision, 2);
  },
  async 'old maps keep their names, version 1 answers and half points'({ api, open }) {
    const page = await open('/', { quiet: true });
    await page.locator('#adventure[data-state=empty]').waitFor();
    const map = api.addMap(undefined, { old: true });
    await page.evaluate(() => fetch('/api/session', { method: 'POST', headers: { 'X-Valley-Request': '1' } }));
    const play = api.addPlay([...api.sessions][0], map, { version: 1, feedback_revision: 2, downloaded_at: '2026-12-01T10:00:00.000Z',
      answers: { outcome: 'stopped', enjoyment: 3.5, game_day: 21 } });
    // A draft the earlier page left behind, with its own half point.
    await page.evaluate(([id, code]) => localStorage.setItem(`valley-pilot:draft:${id}`, JSON.stringify({ map_code: code, base: 2,
      values: { outcome: 'won', enjoyment: '4.5', game_day: '30', decision_or_reason: 'Old note', error_text: '',
        active_minutes: '', idle_turns: '', interest_faded_day: '', game_build: '', difficulty: '', mods: '' } })), [play.id, map]);
    await reloaded(page);
    assert.equal(await page.locator('#pane-title').innerText(), `Valley ${map}`);
    assert.equal(await page.locator('#fact-town').isVisible(), false);
    assert.match(await games(page).innerText(), /Rated 3.5 of 5/);
    assert.equal(await games(page).locator('.star.on').count(), 3);
    assert.equal(await games(page).locator('.star.half').count(), 1);
    assert.equal((await download(page, page.locator('#download-again'))).name, `Valley-${map}.h3m`);
    await tell(page);
    await reportStatus(page, 'restored');
    assert.equal(await field(page, 'Last game day').inputValue(), '30');
    await save(page);
    assert.deepEqual(play.answers, { outcome: 'won', enjoyment: 4.5, game_day: 30, decision_or_reason: 'Old note' });
    assert.equal(play.version, 2);
  },
  async 'lost answer to a save can be repeated'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    await tell(page);
    await pick(page, 'outcome', 'Won');
    api.faults.push({ method: 'PUT', path: FEEDBACK, lose: true });
    await button(page, 'Save answers').click();
    await reportStatus(page, 'Not saved');
    await save(page);
    assert.equal(api.plays[0].feedback_revision, 1);
  },
  async 'play again offers Yes and No and preserves earlier Maybe answers'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    const play = api.plays[0];
    play.answers = { play_again: 'maybe' };
    await tell(page);
    const question = page.getByRole('group', { name: 'Would you play another map like this?' });
    assert.deepEqual(await question.getByRole('radio').count(), 2);
    assert.equal(await question.getByRole('radio', { name: 'Yes' }).isChecked(), false);
    assert.equal(await question.getByRole('radio', { name: 'No' }).isChecked(), false);
    await pick(page, 'outcome', 'Won');
    await save(page);
    assert.deepEqual(play.answers, { play_again: 'maybe', outcome: 'won' });
    await pick(page, 'play_again', 'Yes');
    await save(page);
    assert.deepEqual(play.answers, { play_again: 'yes', outcome: 'won' });
  },
  async 'stale edit offers both reports'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    const other = await open('/');
    await other.locator('#after').waitFor();
    await tell(page);
    await tell(other);
    await pick(other, 'outcome', 'Lost');
    await pick(other, 'play_again', 'No');
    await save(other);
    await pick(page, 'outcome', 'Won');
    await button(page, 'Save answers').click();
    await page.getByRole('group', { name: 'A different report was saved' }).waitFor();
    assert.match(await page.locator('#conflict-saved').innerText(), /How did it go\?\s*Lost[\s\S]*No/);
    assert.deepEqual(api.plays[0].answers, { outcome: 'lost', play_again: 'no' });
    await button(page, 'Save my answers instead').click();
    await reportStatus(page, 'Answers saved');
    assert.deepEqual(api.plays[0].answers, { outcome: 'won' });
    await pick(other, 'outcome', 'Stopped playing');
    await button(other, 'Save answers').click();
    await button(other, 'Use the saved report').click();
    await reportStatus(other, 'saved report is shown');
    assert.equal(await other.getByLabel('Won', { exact: true }).isChecked(), true);
    assert.equal(api.plays[0].feedback_revision, 2);
  },
  async 'newer form version sends nothing'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    api.formVersion = 3;
    await page.locator('#tell-more').click();
    await reportStatus(page, 'newer form');
    assert.equal(await button(page, 'Save answers').isEnabled(), false);
    assert.equal(api.count('PUT', FEEDBACK), 0);
  },
  async 'session expires while a report is being written'({ api, open }) {
    const page = await open('/');
    const map = await downloaded(page);
    await tell(page);
    await pick(page, 'outcome', 'Lost');
    await save(page);
    const old = api.plays[0];
    await openDetails(page);
    await decision(page).fill('Kept text');
    api.sessions.clear();
    await button(page, 'Save answers').click();
    await reportStatus(page, 'Not sent');
    await notice(page, 'session expired');
    assert.equal(await decision(page).inputValue(), 'Kept text');
    await button(page, 'Start a new report').click();
    await reportStatus(page, 'restored');
    await save(page);
    const fresh = api.plays.find(play => play !== old);
    assert.equal(fresh.map_code, map);
    assert.deepEqual(fresh.answers, { outcome: 'lost', decision_or_reason: 'Kept text' });
    assert.deepEqual(old.answers, { outcome: 'lost' });
    assert.equal(await games(page).count(), 1);
  },
  async 'expired session found after a reload keeps the draft and the rating'({ api, open }) {
    const page = await open('/');
    const map = await downloaded(page);
    await tell(page);
    await pick(page, 'outcome', 'The game crashed');
    await field(page, 'Error message').fill('Access violation');
    api.faults.push({ method: 'PATCH', path: FEEDBACK, before: [503, 'unavailable'] });
    await star(page, '#report-stars', 'Poor').click();
    await note(page, '#report-stars').filter({ hasText: 'not saved' }).waitFor();
    api.sessions.clear();
    await page.reload();
    await notice(page, 'session expired');
    await reloaded(page); // Still offered in the next session.
    await button(page, `Start a new report for ${api.maps.get(map).name}`).click();
    await reportStatus(page, 'restored');
    await save(page);
    assert.deepEqual(api.plays.at(-1).answers, { outcome: 'crashed', error_text: 'Access violation', enjoyment: 1 });
    assert.equal(await page.locator('#orphans li').count(), 0);
  },
  async 'expired session does not block a new map'({ api, open }) {
    const page = await open('/');
    await ready(page);
    api.sessions.clear();
    await page.locator('#generate').click();
    await notice(page, 'session expired');
    await page.locator('#adventure[data-state=ready]').waitFor();
    await until(() => api.plays.length === 2);
  },
  async 'lost response reuses the key'({ api, open }) {
    api.sessions.add('x');
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, lose: true });
    const page = await open('/');
    await ready(page);
    const keys = posted(api).map(entry => entry.key);
    assert.ok(keys.length >= 3 && new Set(keys).size === 1);
    assert.equal(api.plays.length, 1);
  },
  async 'reload while waiting collects the same map'({ api, open }) {
    let release;
    // The first answer without a session is a 401. Hold the second, real request.
    api.faults.push({ method: 'POST', path: PLAYS }, { method: 'POST', path: PLAYS, hold: new Promise(done => { release = done; }) });
    const page = await open('/');
    await until(() => api.count('POST', PLAYS) === 2);
    await page.reload();
    release();
    await ready(page);
    assert.equal(api.plays.length, 1);
    assert.equal(new Set(posted(api).map(entry => entry.key)).size, 1);
  },
  async 'pending answers are retried with the same key'({ api, open }) {
    const page = await open('/');
    await ready(page);
    api.faults.push({ method: 'POST', path: PLAYS, before: [409, 'pending', { 'Retry-After': '1' }] },
      { method: 'POST', path: PLAYS, before: [409, 'pending', { 'Retry-After': '1' }] });
    const began = Date.now(), before = posted(api).length;
    await page.locator('#generate').click();
    await mapStatus(page, 'Still working');
    await page.locator('#progress').waitFor({ state: 'hidden' });
    assert.ok(Date.now() - began >= 1900);
    assert.equal(new Set(posted(api).slice(before).map(entry => entry.key)).size, 1);
    assert.equal(api.plays.length, 2);
  },
  async 'failed generation keeps the shown map, and keys follow the answer'({ api, open }) {
    const page = await open('/');
    const map = await ready(page);
    const press = async (fault, message, control = '#generate') => {
      if (fault) api.faults.push({ method: 'POST', path: PLAYS, before: fault });
      await page.locator(control).click();
      if (message) await mapStatus(page, message);
      await page.locator('#progress').waitFor({ state: 'hidden' });
      return posted(api).at(-1).key;
    };
    const failed = await press([503, 'generation_failed'], 'did not work out');
    assert.equal(await code(page), map);
    assert.equal(await page.locator('#download').isVisible(), true);
    const limited = await press([429, 'limited', { 'Retry-After': '7' }], 'Try again in 7 seconds');
    assert.notEqual(limited, failed);
    assert.equal(await press([503, 'unavailable'], 'paused or busy', '#retry'), limited);
    assert.equal(await press([503, 'unavailable'], 'paused or busy'), limited);
    const deleted = await press([409, 'deleted'], 'already removed');
    assert.notEqual(deleted, limited);
    const conflict = await press([409, 'key_conflict'], 'could not be continued');
    assert.notEqual(conflict, deleted);
    assert.equal(await code(page), map);
    assert.notEqual(await press(), conflict);
    assert.equal(await page.locator('#retry').isVisible(), false);
    assert.equal(api.plays.length, 2);
  },
  async 'duplicate clicks send one request'({ api, open }) {
    const page = await open('/');
    await ready(page);
    const before = api.count('POST', PLAYS);
    await page.locator('#generate').evaluate(item => { item.click(); item.click(); item.click(); });
    await until(() => api.plays.length === 2);
    await page.locator('#generate:enabled').waitFor();
    assert.equal(api.count('POST', PLAYS), before + 1);
    await downloaded(page);
    await tell(page);
    await pick(page, 'outcome', 'Won');
    await page.locator('#save').evaluate(item => { item.click(); item.click(); });
    await reportStatus(page, 'Answers saved');
    assert.equal(api.count('PUT', FEEDBACK), 1);
  },
  async 'share with the device, the clipboard, or by hand'({ api, open }) {
    const page = await open('/', { script: () => Object.defineProperty(navigator, 'share', { value: undefined }) });
    const map = await ready(page);
    await button(page, 'Share').click();
    await mapStatus(page, 'copied');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${api.origin}/m/${map}`);
    await until(() => kinds(api, 'map_shared').some(event => event.source === 'copy'));
    const native = await open('/', { script: () => Object.defineProperty(navigator, 'share',
      { value: data => { window.shared = data; return Promise.resolve(); } }) });
    await ready(native);
    await button(native, 'Share').click();
    await until(() => kinds(api, 'map_shared').some(event => event.source === 'native'));
    assert.deepEqual(await native.evaluate(() => window.shared),
      { title: `${api.maps.get(map).name} · H3M Forge`, url: `${api.origin}/m/${map}` });
    const bare = await open('/', { script: () => {
      Object.defineProperty(navigator, 'share', { value: undefined });
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
    } });
    await ready(bare);
    await button(bare, 'Share').click();
    assert.equal(await field(bare, 'Copy this link').inputValue(), `${api.origin}/m/${map}`);
  },
  async 'remove from the list keeps the answers, or delete them'({ api, open }) {
    const page = await open('/');
    const map = await downloaded(page);
    const { name } = api.maps.get(map);
    await star(page, '#after-stars', 'Good').click();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    await act(page, 'Remove', name);
    await button(page, 'Keep it').click();
    assert.equal(await games(page).count(), 1);
    api.faults.push({ method: 'POST', path: /hide$/, before: [503, 'unavailable'] });
    await act(page, 'Remove', name);
    await button(page, 'Remove from my list').click();
    await mapStatus(page, 'was not removed');
    await act(page, 'Remove', name);
    await button(page, 'Remove from my list').click();
    await mapStatus(page, 'was removed');
    assert.equal(await games(page).count(), 0);
    assert.deepEqual(api.plays[0].answers, { enjoyment: 3 });
    await page.goto(`${api.origin}/m/${map}`); // Opening it again brings the same play back.
    await page.locator('#pane-title').filter({ hasText: name }).waitFor();
    await download(page);
    await games(page).first().waitFor();
    assert.equal(api.plays.length, 1);
    assert.match(await games(page).innerText(), /Rated 3 of 5/);
    api.faults.push({ method: 'DELETE', path: /./, lose: true });
    await act(page, 'Remove', name);
    await button(page, 'Remove and delete my answers').click();
    await mapStatus(page, 'was not removed');
    await act(page, 'Remove', name);
    await button(page, 'Remove and delete my answers').click();
    await mapStatus(page, 'was removed');
    assert.equal(api.plays.length, 0);
    assert.ok(api.maps.has(map));
  },
  async 'older adventures are paged'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    const guest = api.plays[0].guest;
    for (let i = 0; i < 44; ++i) api.addPlay(guest, api.addMap('castle'), { downloaded_at: new Date().toISOString() });
    await reloaded(page);
    await games(page).nth(19).waitFor();
    assert.equal(await games(page).count(), 20);
    await button(page, 'Show older adventures').click();
    await games(page).nth(39).waitFor();
    await button(page, 'Show older adventures').click();
    await games(page).nth(44).waitFor();
    assert.equal(await games(page).count(), 45);
    assert.equal(await button(page, 'Show older adventures').isVisible(), false);
  },
  async 'maps that were not downloaded do not hide older adventures'({ api, open }) {
    const page = await open('/');
    await downloaded(page);
    const { guest } = api.plays[0];
    for (let i = 0; i < 44; ++i) api.addPlay(guest, api.addMap('castle'));
    await reloaded(page);
    await games(page).first().waitFor();
    assert.equal(await games(page).count(), 1);
  },
  async 'earlier local history is untouched'({ open }) {
    const page = await open('/');
    const addOld = () => new Promise((done, fail) => {
      const request = indexedDB.open('valley-map-forge', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('maps', { keyPath: 'mapId' });
      request.onerror = fail;
      request.onsuccess = () => {
        const change = request.result.transaction('maps', 'readwrite');
        change.objectStore('maps').put({ mapId: 'old', created: 5 });
        change.oncomplete = () => { request.result.close(); done(); };
      };
    });
    await page.evaluate(addOld);
    await page.reload();
    await downloaded(page);
    const found = await page.evaluate(() => new Promise(done => {
      const request = indexedDB.open('valley-map-forge');
      request.onsuccess = () => {
        const all = request.result.transaction('maps').objectStore('maps').getAll();
        all.onsuccess = () => done({ version: request.result.version, maps: all.result });
      };
    }));
    assert.deepEqual(found, { version: 1, maps: [{ mapId: 'old', created: 5 }] });
    assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map(item => item.name)), ['valley-map-forge']);
  },
  async 'works without any storage'({ api, open }) {
    const page = await open('/', { script: () => {
      for (const name of ['localStorage', 'sessionStorage'])
        Object.defineProperty(window, name, { get() { throw new Error('denied'); } });
    } });
    await downloaded(page);
    await star(page, '#after-stars', 'Good').click();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    await tell(page, page.locator('#after-stars').getByRole('button', { name: 'Tell us more' }));
    await pick(page, 'outcome', 'Won');
    await reportStatus(page, 'does not let the page keep a draft');
    await save(page);
    assert.deepEqual(api.plays[0].answers, { enjoyment: 3, outcome: 'won' });
    await reloaded(page);
    assert.equal(api.plays.length, 1, 'the cookie still knows the games');
  },
  async 'cleared storage loses nothing the service holds'({ api, open }) {
    const page = await open('/');
    const map = await downloaded(page);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await reloaded(page);
    assert.equal(await code(page), map);
    assert.equal(api.plays.length, 1);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.reload(); // A stranger again: a new first map.
    await ready(page);
    assert.equal(api.plays.length, 2);
  },
  async 'Do Not Track and Global Privacy Control send no events'({ api, open }) {
    for (const script of [() => Object.defineProperty(navigator, 'doNotTrack', { value: '1' }),
      () => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })]) {
      const page = await open('/', { fresh: true, script });
      await downloaded(page);
      await page.waitForTimeout(500);
      await page.reload();
      await page.locator('#after').waitFor();
    }
    assert.equal(api.count('POST', EVENTS), 0);
  },
  async 'an events failure disturbs nothing'({ api, open }) {
    for (let i = 0; i < 6; ++i) api.faults.push({ method: 'POST', path: EVENTS, before: [500, 'internal_error'] });
    api.faults.push({ method: 'POST', path: EVENTS, lose: true });
    const page = await open('/');
    await downloaded(page);
    await until(() => api.count('POST', EVENTS) >= 1, 'an events request');
    await page.route('**/api/events', route => route.abort());
    await star(page, '#after-stars', 'Good').click();
    await note(page, '#after-stars').filter({ hasText: 'Thank you!' }).waitFor();
    await button(page, 'Generate new map').click();
    await page.locator('#adventure[data-state=ready]').waitFor();
    assert.equal(await page.locator('#notice').isVisible(), false);
  },
  async 'every screen size shows the download at once'({ api, open, shot }) {
    const { page, map } = await returning({ api, open });
    const sizes = [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [768, 1024], [390, 844], [360, 740]];
    const check = async (where, above, ...wide) => {
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        // Past the next frame, when the page has heard of its new size.
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(scrollTo(0, 0))))));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${where} ${width}`);
        if (!above) continue;
        const box = await page.locator(above).boundingBox();
        assert.ok(box && box.y + box.height <= height, `${where} ${width}×${height}: ${above} ends at ${box?.y + box?.height}`);
        for (const more of width > 1000 ? wide : []) {
          const other = await page.locator(more).boundingBox();
          assert.ok(other && other.y + other.height <= height, `${where} ${width}×${height}: ${more} is cut`);
        }
        await shot(page, `${where}-${width}x${height}`, false);
      }
    };
    await reloaded(page);
    await asked(page).waitFor();
    await check('welcome-downloaded');
    await page.locator('#generate').click();
    await page.locator('#adventure[data-state=ready]').waitFor();
    await asked(page).waitFor();
    await check('welcome-ready', '#download');
    await button(page, 'Remind me later').click();
    await check('ready', '#download', '#preview', '#facts');
    assert.equal(await page.locator('#generate').getAttribute('title'), 'Generate a fresh random map using your selected settings.');
    assert.equal(await page.locator('#generate-description').textContent(), 'Generate a fresh random map using your selected settings.');
    await download(page);
    await tell(page);
    await openDetails(page);
    await check('report');
    await page.goto(`${api.origin}/m/${map}`);
    await page.locator('#after').waitFor();
    await check('shared-mine');
  },
  async 'built files expose nothing private'() {
    const files = (await readdir(dist, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile() && !['CNAME', '.nojekyll'].includes(entry.name));
    const site = JSON.parse(await readFile(process.env.VALLEY_PUBLIC_CONFIG ?? 'public-site.json', 'utf8'));
    assert.deepEqual([...new Set(files.map(file => extname(file.name)))].sort(), ['.css', '.html', '.js', '.png', '.svg', '.webp']);
    // "guarded" and "exploration" are words players read in the form; the measures of that name are not.
    const banned = /wasm|\bseeds?\b|profile|guarded(?!_places| places| treasures)|release|minimap|assignment|calibration|manifest|metric|research|playtest|generatorVersion|sourceMappingURL|V01|https?:\/\/(?!www\.w3\.org\/)/i;
    for (const file of files.filter(file => !['.png', '.webp'].includes(extname(file.name)))) {
      let content = await readFile(resolve(file.parentPath, file.name), 'utf8');
      for (const url of [site.page, site.api, site.contact]) content = content.replaceAll(url, '');
      const found = banned.exec(content.replace(/\bprofile_version\b/g, '')); // The field behind the version label.
      assert.equal(found?.[0], undefined, file.name);
    }
    const html = await readFile(resolve(dist, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /<style|style=|\son\w+=|<script(?![^>]*\ssrc=)/i);
    assert.ok(html.includes(`og:image" content="${site.page}/share.png"`));
    assert.match(html, /About this site/);
    assert.match(html, /<title>H3M Forge — Heroes III Random Map Generator<\/title>/);
    assert.match(html, /Every adventure you rate helps us forge better maps\./);
    assert.doesNotMatch(html, /Valley Map Forge/);
  },
};

const chosen = Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ''));
const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE || undefined });
const failures = [];
async function run(name, test) {
  const api = await mock(), contexts = [], errors = [];
  let shared;
  const context = async () => {
    const made = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], reducedMotion: 'reduce' });
    contexts.push(made);
    await made.route('**/*', route => {
      if (route.request().url().startsWith(api.origin)) return route.continue();
      errors.push(`External request ${route.request().url()}`);
      return route.abort();
    });
    return made;
  };
  // quiet: a browser that had its first map already, so the page makes none by itself.
  const open = async (path, { fresh = false, script, quiet = false, size } = {}) => {
    const target = fresh ? await context() : shared ??= await context();
    const page = await target.newPage();
    page.setDefaultTimeout(10_000);
    if (size) await page.setViewportSize(size);
    if (quiet) await page.addInitScript(() => localStorage.setItem('valley-pilot:auto', 'true'));
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) errors.push(message.text()); });
    if (script) await page.addInitScript(script);
    await page.goto(api.origin + path);
    return page;
  };
  const shot = async (page, file, fullPage = true) => {
    if (process.env.VALLEY_SCREENSHOTS)
      await page.screenshot({ path: resolve(process.env.VALLEY_SCREENSHOTS, `${file}.png`), fullPage });
  };
  try {
    await test({ api, open, shot });
    assert.deepEqual(api.violations, []);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n${error.stack}\n${JSON.stringify(api.violations)} ${errors.join('\n')}`);
  } finally {
    await Promise.all(contexts.map(item => item.close()));
    await api.close();
  }
}
const began = Date.now();
try {
  // Every test has its own mock server and contexts, so a few can run side by side.
  const queue = [...chosen];
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(...queue.shift()); }));
} finally {
  await browser.close();
}
console.log(`${chosen.length - failures.length} passed, ${failures.length} failed in ${Math.round((Date.now() - began) / 1000)} s`);
if (failures.length || !chosen.length) process.exitCode = 1;
