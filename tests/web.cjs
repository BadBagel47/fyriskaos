// Web basics (F-067) and Playtest (F-066) on a phone-sized touch screen:
//   1. taps open the settings and change them, and leave no focus behind;
//      buttons are at least 44 px to tap, the keyboard gets a focus ring;
//   2. without a tester link only the light entry loads and nothing is sent;
//   3. with one (against a stand-in for the admin page) the panel shows, and
//      a report carries the version, the game's state and a real picture.
// Usage: node tests/web.cjs [screenshot-dir]

const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const shots = process.argv[2];
const port = 9000 + Math.floor(Math.random() * 900);
const fail = (msg) => {
  console.error('FAIL:', msg);
  process.exitCode = 1;
};

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  const open = async (hash) => {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: shots ? 2 : 1 });
    const page = await context.newPage();
    const got = { kit: [], sent: [], errors: [] };
    page.on('pageerror', (e) => got.errors.push(String(e)));
    page.on('request', (r) => /vendor\/network-kit/.test(r.url()) && got.kit.push(r.url().split('/').pop()));
    await page.route('https://network-kit-admin.l8p1.workers.dev/**', async (route) => {
      const what = new URL(route.request().url()).pathname.split('/').pop();
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-playtest-token' } });
      got.sent.push({ what, body: route.request().postDataBuffer() });
      const json = what === 'check' ? { game: 'fyriskaos', label: 'Test', expires: Date.now() + 864e5, reported: [] } : { id: 'x1' };
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await page.goto(`http://127.0.0.1:${port}/index.html?q=low${hash}`);
    await page.waitForFunction(() => window.__fyriskaos, null, { timeout: 60000 });
    return { page, got };
  };
  try {
    // 1. Taps, sizes and focus.
    const { page, got } = await open('');
    await page.tap('#btn-start');
    await page.waitForFunction(() => document.getElementById('start').hidden, null, { timeout: 20000 });
    await page.tap('#btn-settings');
    await page.waitForFunction(() => !document.getElementById('settings').hidden, null, { timeout: 10000 }).catch(() => fail('a tap does not open the settings'));
    if (!process.exitCode) {
      const before = await page.textContent('#set-quality');
      await page.tap('#set-quality');
      await page.waitForFunction((t) => document.getElementById('set-quality').textContent !== t, before, { timeout: 10000 }).catch(() => fail('a tap does not change the graphics level'));
      if (shots) await page.screenshot({ path: path.join(shots, 'settings.png') });
    }
    const facts = await page.evaluate(() => {
      const small = [...document.querySelectorAll('#settings .btn')].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.id);
      const s = document.getElementById('settings');
      return { small, active: document.activeElement.tagName, fits: s.getBoundingClientRect().bottom <= innerHeight && s.scrollHeight <= s.clientHeight + 1, viewport: document.querySelector('meta[name=viewport]').content };
    });
    if (facts.small.length) fail(`settings buttons under 44 px: ${facts.small}`);
    if (facts.active !== 'BODY') fail(`a tap leaves the focus on ${facts.active}`);
    if (!facts.fits) fail('the settings do not fit on the screen');
    if (/user-scalable=no|maximum-scale/.test(facts.viewport)) fail('zooming is blocked');
    // The keyboard: a ring on the focused button, and Enter presses it instead
    // of taking the bike; a mouse click works too.
    const was = await page.textContent('#set-fps');
    await page.focus('#set-quality');
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => [document.activeElement.id, getComputedStyle(document.activeElement).outlineStyle]);
    if (ring.join() !== 'set-fps,solid') fail(`no focus ring for the keyboard (${ring})`);
    await page.keyboard.press('Enter');
    if ((await page.textContent('#set-fps')) === was) fail('Enter does not press the focused button');
    if (await page.evaluate(() => window.__fyriskaos.input.actionQueued || !!window.__fyriskaos.game.player.vehicle)) fail('Enter on a button also reached the game');
    await page.mouse.click(...(await page.locator('#set-close').boundingBox().then((q) => [q.x + 20, q.y + 20])));
    if (!(await page.evaluate(() => document.getElementById('settings').hidden))) fail('a mouse click does not close the settings');
    // 2. No tester link.
    await page.waitForFunction(() => window.__fyriskaos.modelsReady, null, { timeout: 60000 });
    if (got.kit.join() !== 'playtest-entry.js') fail(`without a tester link network-kit loaded ${got.kit.join()}`);
    if (got.sent.length) fail('without a tester link something was sent');
    if (got.errors.length) fail(`errors: ${got.errors.join('; ')}`);
    await page.context().close();

    // 3. A tester.
    const t = await open('&kvall#nk-tester=pt_fyriskaos.test');
    await t.page.tap('#btn-start');
    await t.page.waitForFunction(() => window.__fyriskaos.modelsReady, null, { timeout: 60000 });
    const panel = t.page.locator('.nkp');
    await panel.waitFor({ timeout: 20000 }).catch(() => fail('no Playtest panel with a tester link'));
    if (t.page.url().includes('nk-tester')) fail('the tester link stays in the address');
    if (shots) await t.page.screenshot({ path: path.join(shots, 'playtest-1.png') });
    await panel.getByText('Kvällsljus och glöd').tap();
    // Typing in the panel must not steer the game.
    const at = await t.page.evaluate(() => [window.__fyriskaos.game.player.x, window.__fyriskaos.game.player.y]);
    await panel.locator('textarea').first().tap();
    await t.page.keyboard.type('Snyggt, was de wasd');
    await t.page.waitForTimeout(400);
    const after = await t.page.evaluate(() => [window.__fyriskaos.game.player.x, window.__fyriskaos.game.player.y]);
    if (Math.hypot(at[0] - after[0], at[1] - after[1]) > 0.2) fail('typing in the panel moved the player');
    await panel.getByText('Ta skärmbild').tap();
    await panel.locator('img').first().waitFor({ timeout: 20000 }).catch(() => fail('no picture was taken'));
    await panel.getByText('Fungerade', { exact: true }).tap();
    if (shots) await t.page.screenshot({ path: path.join(shots, 'playtest-2.png') });
    await panel.getByText('Skicka', { exact: true }).tap();
    for (let i = 0; i < 100 && !t.got.sent.some((q) => q.what === 'report'); i++) await t.page.waitForTimeout(100);
    const rep = t.got.sent.find((q) => q.what === 'report');
    if (!rep) fail('no report was sent');
    else {
      const text = rep.body.toString();
      for (const need of ['F-061', 'Snyggt', '"kvall":1', '"uppdrag"', '"grafik":"low (low)"', '"version":"']) if (!text.includes(need)) fail(`the report lacks ${need}: ${text.slice(0, 900)}`);
    }
    const pic = t.got.sent.find((q) => q.what === 'image');
    // A blank picture of this size is about 3 kB as JPEG; a real one far more.
    if (!pic || pic.body.length < 12000) fail(`the picture is missing or empty (${pic ? pic.body.length : 0} bytes)`);
    if (t.got.errors.length) fail(`errors with the panel: ${t.got.errors.join('; ')}`);
    if (!process.exitCode) console.log(`OK: taps, mouse, keyboard focus, tap sizes, zoom, no Playtest without a link, a report with context and a picture of ${Math.round(pic.body.length / 1000)} kB`);
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
