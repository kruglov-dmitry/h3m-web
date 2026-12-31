// Real browser phases of backend/deploy/acceptance.py, which starts the stack and
// switches releases between them. Prints one JSON line. Profiles live in VALLEY_STATE,
// so closing and reopening a browser works as it does for a player.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const { VALLEY_ORIGIN: origin, VALLEY_STATE: state, VALLEY_EXPIRE: expire, CHROME_EXECUTABLE } = process.env;
const [phase, code] = process.argv.slice(2);

async function player(name, body) {
  // The flag, not ignoreHTTPSErrors: that one covers a page's requests but not its downloads. Chrome may drop its
  // connections just after it starts, and a download that then opens a new one is cancelled for the test certificate.
  const context = await chromium.launchPersistentContext(join(state, name), {
    executablePath: CHROME_EXECUTABLE || undefined, headless: true, acceptDownloads: true, args: ['--ignore-certificate-errors'],
  });
  context.setDefaultTimeout(15_000);
  try {
    const page = context.pages()[0] ?? await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); });
    page.on('request', request => { if (!request.url().startsWith(origin)) problems.push(request.url()); });
    const result = await body(page, context);
    assert.deepEqual(problems, []);
    return result;
  } finally {
    await context.close();
  }
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const report = page => page.getByRole('status', { name: 'Report status' });
const field = (page, group, name) => page.locator(`[data-field="${group}"]`).getByLabel(name, { exact: true });
const row = (page, mapCode) => page.locator('#games > li').filter({ hasText: `Map #${mapCode}` });
const shownCode = async page => (await page.locator('#current-code').innerText()).replace('Map #', '');

async function download(page, link = page.locator('#download')) {
  const pending = page.waitForEvent('download');
  await link.click();
  const file = await pending;
  const bytes = await readFile(await file.path());
  return { name: file.suggestedFilename(), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function openReport(page, mapCode) {
  const menu = row(page, mapCode).locator('details.menu');
  if (!await menu.evaluate(item => item.open)) await menu.locator('summary').click();
  await row(page, mapCode).getByRole('button', { name: /^Tell us more about / }).click();
  await page.locator('#report-fields:enabled').waitFor();
}

async function openDetails(page) {
  if (!await page.locator('#details').evaluate(item => item.open)) await page.locator('#details > summary').click();
}

async function save(page) {
  await button(page, 'Save answers').click();
  await report(page).filter({ hasText: 'Answers saved' }).waitFor();
}

const phases = {
  // Release A: a new player gets a first map by itself and downloads it.
  async first() {
    return player('one', async (page, context) => {
      await page.goto(origin);
      await page.locator('#adventure[data-state=ready]').waitFor();
      const made = await shownCode(page);
      const name = await page.locator('#pane-title').innerText();
      await page.locator('#preview').waitFor();
      const file = await download(page);
      assert.equal(file.name, `${name}.h3m`);
      await page.locator('#after').waitFor();
      const cookie = (await context.cookies()).find(item => item.name === '__Host-valley');
      assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Lax' && cookie.path === '/');
      assert.ok(cookie.expires > Date.now() / 1000 + 30 * 86400, 'the cookie outlives a long game');
      return { code: made, ...file };
    });
  },
  // Disposable feedback-only acceptance, after first() has created a map.
  async feedback() {
    const read = page => page.evaluate(async map => {
      const { items } = await (await fetch('/api/plays')).json();
      const play = items.find(item => item.map_code === map);
      const response = await fetch('/api/plays/' + play.id + '/feedback');
      return { id: play.id, ...await response.json() };
    }, code);
    const text = 'Synthetic feedback save-status acceptance';
    const original = await player('one', async page => {
      await page.goto(origin);
      await openReport(page, code);
      await openDetails(page);
      await page.getByLabel('A decision you remember, or why you stopped').fill(text);
      await report(page).filter({ hasText: 'Unsaved answers — save to submit your feedback' }).waitFor();
      const before = await read(page);
      assert.equal(before.revision, 0);
      assert.equal(before.answers, null);
      return before.id;
    });
    await player('two', async page => {
      await page.goto(`${origin}/m/${code}`);
      await page.locator('#adventure[data-state=shared]').waitFor();
      await download(page);
      await page.locator('#after').waitFor();
      await openReport(page, code);
      await openDetails(page);
      assert.equal(await page.getByLabel('A decision you remember, or why you stopped').inputValue(), '');
      const own = await read(page);
      assert.notEqual(own.id, original);
      assert.equal(own.revision, 0);
      assert.equal(own.answers, null);
      assert.equal(await page.evaluate(async id => (await fetch('/api/plays/' + id + '/feedback')).status, original), 404);
    });
    await player('one', async page => {
      await page.goto(origin);
      await openReport(page, code);
      await report(page).filter({ hasText: 'Unsaved answers — save to submit your feedback' }).waitFor();
      assert.equal(await page.getByLabel('A decision you remember, or why you stopped').inputValue(), text);
      await save(page);
      const after = await read(page);
      assert.equal(after.revision, 1);
      assert.deepEqual(after.answers, { decision_or_reason: text });
    });
    await player('one', async page => {
      await page.goto(origin);
      await openReport(page, code);
      assert.match(await page.locator('#report-state').innerText(), /Your answers are saved/);
      assert.equal(await page.getByLabel('A decision you remember, or why you stopped').inputValue(), text);
    });
    return { revision: 1, guests: 2, recovered: true };
  },
  // Release B: the first player returns, a second one joins the same map.
  async second() {
    const back = await player('one', async page => {
      await page.goto(origin);
      const file = await download(page, row(page, code).getByRole('link', { name: /^Download / }));
      await row(page, code).getByRole('button', { name: 'Very good', exact: true }).click();
      await row(page, code).locator('.star-note').filter({ hasText: 'Thank you' }).waitFor();
      await openReport(page, code);
      await field(page, 'outcome', 'Won').check();
      await openDetails(page);
      await page.getByLabel('Turns with nothing to do').fill('0');
      await save(page);
      await button(page, 'Close').click();
      await button(page, 'Rampart').click();
      await page.getByRole('button', { name: /^Generate new map/ }).click();
      await page.locator('#current-code').filter({ hasNotText: code }).waitFor();
      await page.locator('#adventure[data-state=ready]').waitFor();
      await page.locator('#current-town').filter({ hasText: 'Rampart' }).waitFor();
      return { file, code: await shownCode(page) };
    });
    const shared = await player('two', async (page, context) => {
      await page.goto(`${origin}/m/${code}`);
      await page.locator('#adventure[data-state=shared] #pane-title:not(:empty)').waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal((await context.cookies()).length, 0, 'opening a link creates no session');
      const file = await download(page); // One click joins and downloads.
      await page.locator('#after').waitFor();
      await openReport(page, code);
      await field(page, 'outcome', 'The map did not load').check();
      await page.getByLabel('Error message').fill('Synthetic load error');
      await page.getByLabel('Game version').fill('Synthetic build');
      await save(page);
      return file;
    });
    await player('one', async page => {
      await page.goto(origin);
      await openReport(page, code);
      assert.ok(await field(page, 'outcome', 'Won').isChecked(), 'the other report is separate');
      assert.equal(await page.locator('#report-stars .star.on').count(), 4);
      assert.equal(await page.getByLabel('Turns with nothing to do').inputValue(), '0');
    });
    return { back: back.file, next: back.code, shared };
  },
  // The second player's session expires with an unsaved form open.
  async expired() {
    return player('two', async page => {
      await page.goto(origin);
      await openReport(page, code);
      await field(page, 'outcome', 'Still playing').check();
      await openDetails(page);
      const note = page.getByLabel('A decision you remember, or why you stopped');
      await note.fill('Synthetic unsaved note');
      const [command, ...args] = JSON.parse(expire);
      execFileSync(command, args, { stdio: 'ignore' });
      await button(page, 'Save answers').click();
      await report(page).filter({ hasText: 'Not sent' }).waitFor();
      assert.equal(await note.inputValue(), 'Synthetic unsaved note');
      await button(page, 'Start a new report').click();
      await page.locator('#report-fields:enabled').waitFor();
      assert.equal(await note.inputValue(), 'Synthetic unsaved note');
      await save(page);
      return { file: await download(page) };
    });
  },
};

console.log(JSON.stringify(await phases[phase]()));
