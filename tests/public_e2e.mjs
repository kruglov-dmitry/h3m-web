// Real browser phases of the two-address part of backend/deploy/acceptance.py: the published page on
// one origin, the service on another. Prints one JSON line. Profiles live in VALLEY_STATE.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const { VALLEY_PAGE: site, VALLEY_API: api, VALLEY_FOREIGN: foreign, VALLEY_STATE: state,
  VALLEY_STOP: stop, VALLEY_START: start, CHROME_EXECUTABLE } = process.env;
const [phase, code] = process.argv.slice(2);
const run = command => { const [name, ...args] = JSON.parse(command); execFileSync(name, args, { stdio: 'ignore' }); };

async function player(name, body, origins = [site, api]) {
  // The flag, not ignoreHTTPSErrors: that one covers a page's requests but not its downloads. Chrome may drop its
  // connections just after it starts, and a download that then opens a new one is cancelled for the test certificate.
  const context = await chromium.launchPersistentContext(join(state, name), {
    executablePath: CHROME_EXECUTABLE || undefined, headless: true, acceptDownloads: true, args: ['--ignore-certificate-errors'],
  });
  context.setDefaultTimeout(20_000);
  try {
    const page = context.pages()[0] ?? await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); });
    page.on('request', request => {
      if (!origins.some(origin => request.url().startsWith(origin + '/'))) problems.push(request.url());
    });
    const result = await body(page, context);
    assert.deepEqual(problems, []);
    return result;
  } finally {
    await context.close();
  }
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const mapStatus = (page, text) => page.getByRole('status', { name: 'Map status' }).filter({ hasText: text }).waitFor();
const reportStatus = (page, text) => page.getByRole('status', { name: 'Report status' }).filter({ hasText: text }).waitFor();
const notice = (page, text) => page.getByRole('status', { name: 'Notice' }).filter({ hasText: text }).waitFor();
const note = page => page.getByLabel('A decision you remember, or why you stopped');
const outcome = (page, name) => page.locator('[data-field=outcome]').getByLabel(name, { exact: true });
const row = (page, map) => page.locator('#games > li').filter({ hasText: `Map #${map}` });
const shownCode = async page => (await page.locator('#current-code').innerText()).replace('Map #', '');

async function download(page) {
  const pending = page.waitForEvent('download');
  await page.locator('#download').click();
  const file = await pending;
  const bytes = await readFile(await file.path());
  return { name: file.suggestedFilename(), sha256: createHash('sha256').update(bytes).digest('hex') };
}
async function openMenu(page, map) {
  const menu = row(page, map).locator('details.menu');
  if (!await menu.evaluate(item => item.open)) await menu.locator('summary').click();
}
async function openReport(page, map) {
  await openMenu(page, map);
  await row(page, map).getByRole('button', { name: /^Tell us more about / }).click();
  await page.locator('#report-fields:enabled').waitFor();
}
async function openDetails(page) {
  if (!await page.locator('#details').evaluate(item => item.open)) await page.locator('#details > summary').click();
}
async function save(page) {
  await button(page, 'Save answers').click();
  await reportStatus(page, 'Answers saved');
}

const phases = {
  // A new player gets a map, downloads it, rates, reports and shares it.
  async make() {
    return player('one', async (page, context) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
      await page.goto(site);
      await page.getByRole('heading', { name: 'About this site' }).waitFor();
      await page.getByText('What is stored, and how to remove it').click();
      await page.getByText('Reports are kept until you remove them').waitFor();
      await page.locator('#adventure[data-state=ready]').waitFor();
      const made = await shownCode(page);
      const name = await page.locator('#pane-title').innerText();
      await page.locator('#preview').waitFor(); // The picture from the other address is allowed.
      const file = await download(page);
      assert.equal(file.name, `${name}.h3m`);
      const cookie = (await context.cookies(api)).find(item => item.name === '__Host-valley');
      assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Lax' && cookie.path === '/');
      // Writes that need a preflight: add, replace, then delete a second map.
      await page.locator('#after-stars').getByRole('button', { name: 'Very good', exact: true }).click();
      await page.locator('#after-stars .star-note').filter({ hasText: 'Thank you' }).waitFor();
      await openReport(page, made);
      await outcome(page, 'Won').check();
      await save(page);
      await button(page, 'Close').click();
      await button(page, 'Generate new map').click();
      await page.locator('#current-code').filter({ hasNotText: made }).waitFor();
      await page.locator('#adventure[data-state=ready]').waitFor();
      const spare = await shownCode(page);
      await download(page); // Only downloaded maps are listed.
      await openMenu(page, spare);
      await row(page, spare).getByRole('button', { name: /^Remove / }).click();
      await button(page, 'Remove and delete my answers').click();
      await mapStatus(page, 'was removed');
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site });
      await row(page, made).getByRole('button', { name: /^Share / }).click();
      await mapStatus(page, 'copied');
      const link = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(link, `${site}/?m=${made}`);
      await button(page, 'Open map').click();
      await page.getByLabel('Map code', { exact: true }).fill(made.toLowerCase());
      await page.keyboard.press('Enter');
      await page.waitForURL(`${site}/?m=${made}`);
      await page.locator('#current-code').filter({ hasText: made }).waitFor();
      return { code: made, link, ...file };
    });
  },
  // A second browser opens the shared link and reports on the same file.
  async shared() {
    return player('two', async (page, context) => {
      await page.goto(`${site}/?m=${code}`);
      await page.locator('#adventure[data-state=shared] #pane-title:not(:empty)').waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal((await context.cookies()).length, 0, 'opening a link creates no session');
      const file = await download(page); // One click joins and downloads.
      await page.locator('#after').waitFor();
      await openReport(page, code);
      assert.equal(await outcome(page, 'Won').isChecked(), false, 'the other report is separate');
      await outcome(page, 'Lost').check();
      await save(page);
      return file;
    });
  },
  // The service goes away with a report half written, then comes back.
  async offline() {
    const text = 'Synthetic draft written while the computer was asleep';
    await player('one', async page => {
      await page.goto(site);
      await openReport(page, code);
      await openDetails(page);
      await note(page).fill(text);
      run(stop);
      await button(page, 'Save answers').click();
      await reportStatus(page, 'It runs on a home computer');
      await reportStatus(page, 'Your answers are still here');
      assert.equal(await note(page).inputValue(), text);
      await page.reload();
      await notice(page, 'Your adventures could not be loaded. The server did not answer. It runs on a home computer');
      await button(page, 'Create a map').click();
      await mapStatus(page, 'so try again later');
      await page.goto(`${site}/?m=${code}`);
      await notice(page, 'It runs on a home computer');
      await button(page, 'Dismiss').click();
      await page.locator('#download').click();
      await notice(page, 'It runs on a home computer'); // The page stays instead of leaving for an error page.
      assert.equal(page.url(), `${site}/?m=${code}`);
    });
    run(start);
    return player('one', async page => {
      await page.goto(site);
      await openReport(page, code);
      assert.equal(await note(page).inputValue(), text);
      await reportStatus(page, 'Unsaved answers — save to submit your feedback. Your draft was restored.');
      await save(page);
      return { restored: true };
    });
  },
  // Another page of the same site, with the player's cookie, gets nothing and changes nothing.
  async foreign() {
    return player('one', async page => {
      await page.goto(foreign);
      return page.evaluate(async api => {
        const attempt = async (path, options) => {
          try { return (await fetch(api + path, { credentials: 'include', ...options })).status; } catch { return 'blocked'; }
        };
        const ours = { 'X-Valley-Request': '1', 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() };
        return [
          await attempt('/api/plays'),
          await attempt('/api/options'),
          await attempt('/api/plays', { method: 'POST', headers: ours, body: '{}' }),
          await attempt('/api/session', { method: 'POST', headers: { 'X-Valley-Request': '1' } }),
          await attempt('/api/session', { method: 'POST', mode: 'no-cors' }),
        ];
      }, api);
    }, [foreign, api]);
  },
};

console.log(JSON.stringify(await phases[phase]()));
