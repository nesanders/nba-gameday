// Stale / stuck data: request timeouts, the cache probe, the watchdog, and the diagnostics panel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes, HANG } from './harness.js';

const G = '401910032';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// What ESPN's core API returned ~4 minutes after the summary: 138 plays, clock 8:08 ("fresh"), versus the 129 plays /
// 9:06 the summary showed ("stale": what a cache serving an old copy would hand back).
const fresh = { plays: fixture('core-plays-' + G), status: fixture('core-status-' + G) };
const stale = { plays: { ...fresh.plays, items: fresh.plays.items.slice(0, 129) }, status: { ...fresh.status, displayClock: '9:06' } };
const bypassed = u => u.searchParams.has('_');
const setCore = (app, pick) => {
  app.routes['core:plays:' + G] = u => pick(u).plays;
  app.routes['core:status:' + G] = u => pick(u).status;
};

async function gameApp(extra = {}) {
  const app = await boot({ hash: '#g=' + G, routes: defaultRoutes(), ...extra });
  await app.settle(() => app.$$('#list li').length === 129 && /^Live/.test(app.$('#status').textContent));
  app.calls.length = 0; app.delays.length = 0;
  setCore(app, () => fresh);
  return app;
}

// ---------------------------------------------------------------- timeouts and failures
test('a hung request times out instead of freezing the loop', async () => {
  const app = await gameApp();
  app.routes['core:status:' + G] = () => HANG;
  app.eval('NET.timeout = 40');
  await app.eval('loadPBP()');
  assert.match(app.$('#status').textContent, /last refresh failed \(timed out\)/);
  assert.ok(app.$('#status').classList.contains('err'));
  assert.ok(app.delays.some(d => d.fn === 'loadPBP'), 'the next poll is still scheduled');
  const report = app.eval('diagReport()');
  assert.match(report, /GET status FAILED timed out after \d+ms/);
  assert.match(report, /TICK lite FAILED: timed out/);
  assert.match(report, /· 1 timed out ·/);
});

test('failed lightweight updates are shown; two in a row switch to full updates for a while', async () => {
  const app = await gameApp();
  delete app.routes['core:status:' + G]; delete app.routes['core:plays:' + G];          // those requests now 404
  await app.eval('loadPBP()');
  assert.match(app.$('#status').textContent, /last refresh failed \(HTTP 404\)/);
  await app.eval('loadPBP()');
  assert.ok(app.eval('live.liteOff') > Date.now());
  assert.match(app.eval('diagReport()'), /lightweight updates failed twice: using full updates for 5 min/);
  app.calls.length = 0;
  await app.eval('loadPBP()'); await app.eval('loadPBP()');
  assert.deepEqual(app.calls.map(c => c.key), ['summary:' + G, 'summary:' + G]);          // a full success does not bring lite back
  assert.match(app.$('#status').textContent, /^Live · checked /);
  setCore(app, () => fresh);
  app.eval('live.liteOff = 0');                                                          // the pause is over
  app.calls.length = 0;
  await app.eval('loadPBP()');
  assert.deepEqual(app.calls.map(c => c.key).sort(), ['core:plays:' + G, 'core:status:' + G]);
});

// ---------------------------------------------------------------- stale data
test('stale cache: the probe notices, turns cache bypass on, and the page catches up', async () => {
  const app = await gameApp();
  setCore(app, u => (bypassed(u) ? fresh : stale));
  app.eval('NET.stallMs = 0');
  await sleep(5);
  await app.eval('loadPBP()');                                                           // the stale copy: nothing new
  assert.equal(app.$$('#list li').length, 129);
  await app.settle(() => app.eval('settings.bust') === true && app.$$('#list li').length === 138);
  const report = app.eval('diagReport()');
  assert.match(report, /PROBE normal: 129 plays.*fresh: 138 plays.*STALE CACHE/);
  assert.match(report, /cache bypass ON \(turned on automatically/);
  assert.equal(JSON.parse(app.window.localStorage.getItem('nbapbp.settings')).bust, true, 'saved');
  app.calls.length = 0;                                                                  // from now on every ESPN call is unique
  await app.eval('loadPBP()');
  assert.ok(app.calls.length >= 2 && app.calls.every(c => /[?&]_=\d+$/.test(c.url)));
  assert.match(app.$('#status').textContent, /^Live · checked /);
});

test('a long pause with identical data both ways is not blamed on a cache', async () => {
  const app = await gameApp();
  setCore(app, () => stale);
  app.eval('NET.stallMs = 0');
  await sleep(5);
  await app.eval('loadPBP()');
  await app.settle(() => /PROBE same data both ways/.test(app.eval('diagReport()')));
  assert.equal(app.eval('settings.bust'), false);
  assert.equal(app.eval('net.probes'), 1);
  app.calls.length = 0;
  await app.eval('loadPBP()');
  assert.equal(app.calls.length, 2, 'only the normal two requests: no second probe so soon');
});

test('the status says when the data last changed; tapping it refreshes everything, bypassing caches once', async () => {
  const app = await gameApp();
  const freshSummary = { ...fixture('summary-' + G), plays: fresh.plays.items };
  app.routes['summary:' + G] = u => (bypassed(u) ? freshSummary : 'summary-' + G);
  setCore(app, u => (bypassed(u) ? fresh : stale));
  app.eval('NET.stallMs = 0; live.lastProbe = Date.now()');                              // keep the automatic probe out of this test
  await sleep(5);
  await app.eval('loadPBP()');
  assert.match(app.$('#status').textContent, /^Live · checked .* · no new plays since .* · tap to refresh$/);
  assert.ok(app.$('#status').classList.contains('tap'));
  app.$('#status').click();
  await app.settle(() => app.$$('#list li').length === 138 && app.eval('net.bustOnce') === false);
  assert.match(app.eval('diagReport()'), /MANUAL refresh/);
  assert.equal(app.eval('settings.bust'), false, 'one-off: the setting is unchanged');
  assert.ok(app.calls.some(c => c.key === 'summary:' + G && /[?&]_=/.test(c.url)));
});

test('scores stuck on the cards: a stale scoreboard is detected and replaced', async () => {
  const board = fixture('scoreboard');
  const staleBoard = structuredClone(board);
  const ev = board.events.find(e => e.status.type.state === 'in');
  const staleComp = staleBoard.events.find(e => e.id === ev.id).competitions[0];
  staleComp.competitors.forEach(c => (c.score = '1'));
  const app = await boot({ hash: '', routes: { ...defaultRoutes(), scoreboard: u => (bypassed(u) ? board : staleBoard) } });
  await app.settle(() => app.$$('#homeGames .gc').length === 7);
  const awayScore = () => app.eval(`state.games.find(g => g.id === '${ev.id}').away.score`);
  assert.equal(awayScore(), '1');
  app.eval('NET.sbStallMs = 0');
  await sleep(5);
  await app.eval('loadScoreboard()');
  await app.settle(() => app.eval('settings.bust') === true && awayScore() === ev.competitions[0].competitors.find(c => c.homeAway === 'away').score);
  assert.match(app.eval('diagReport()'), /PROBE scoreboard: normal and fresh copies differ -> STALE CACHE/);
});

test('a day with every game final still gets a slow scoreboard check; past days never poll', async () => {
  const sb = fixture('scoreboard');
  sb.events = sb.events.filter(e => e.status.type.state === 'post');
  const app = await boot({ hash: '', routes: { ...defaultRoutes(), scoreboard: sb } });
  await app.settle(() => app.delays.some(d => d.fn === 'loadScoreboard'));
  assert.equal(app.delays.find(d => d.fn === 'loadScoreboard').ms, 1800000);
  const past = await boot({ hash: '#d=20261121', routes: { ...defaultRoutes(), 'scoreboard:20261121': sb } });
  await past.settle(() => past.$$('#homeGames .gc').length > 0);
  assert.equal(past.delays.some(d => d.fn === 'loadScoreboard'), false);
});

// ---------------------------------------------------------------- watchdog
test('the watchdog restarts a game loop that stopped without a timer', async () => {
  const app = await gameApp();
  app.eval("stop('pbp'); net.started.pbp = 0; NET.watchMs = 0; NET.stuckMs = 0");
  assert.equal(app.eval('!!due.pbp'), false);
  await app.settle(() => /WATCHDOG: game updates had stopped/.test(app.eval('diagReport()')) && app.eval('!!due.pbp'), 3000);
});

// ---------------------------------------------------------------- settings and diagnostics panel
test('"Bypass caches" adds a changing parameter to ESPN calls only, and can be switched in the panel', async () => {
  const app = await boot({ hash: '#g=' + G, routes: { ...defaultRoutes(), 'data:x.json': {} }, storage: { 'nbapbp.settings': { v: 2, bust: true } } });
  await app.settle(() => /^Live/.test(app.$('#status').textContent));
  const espn = app.calls.filter(c => !c.key.startsWith('data:'));
  assert.ok(espn.length >= 2 && espn.every(c => /[?&]_=\d+$/.test(c.url)), 'ESPN calls are unique');
  assert.match(app.eval('diagReport()'), /GET summary\* 200/);                           // * = bypassed
  await app.eval("getJSON('data/x.json', null, { cache: 'no-cache' })");
  assert.doesNotMatch(app.calls.at(-1).url, /_=/, 'same-origin data files keep their normal caching');
  // the panel checkbox
  app.$('#gear').click();
  const box = app.$$('#setControls input[type=checkbox]').find(b => /Bypass caches/.test(b.parentElement.textContent));
  assert.equal(box.checked, true);
  box.checked = false; box.dispatchEvent(new app.window.Event('change'));
  assert.equal(app.eval('settings.bust'), false);
  assert.equal(app.window.localStorage.getItem('nbapbp.settings'), JSON.stringify({ v: 2 }), 'back to defaults: nothing stored but the version');
});

test('diagnostics panel: report with environment and request log, live updates, copy', async () => {
  const app = await gameApp();
  let copied = '';
  Object.defineProperty(app.window.navigator, 'clipboard', { value: { writeText: async t => { copied = t; } }, configurable: true });
  app.$('#gear').click();
  const text = () => app.$('#diagText').textContent;
  assert.equal(text(), '', 'nothing rendered while the section is closed');
  app.$('#diag').open = true; app.$('#diag').dispatchEvent(new app.window.Event('toggle'));
  assert.match(text(), /^NBA Gameday diagnostics/);
  assert.match(text(), /browser: .+/);
  assert.match(text(), /network: online=true · tab \w+ · connection unknown/);
  assert.match(text(), /view: game 401910032 \(in\) · next updates: game in \d+s, scores in \d+s/);
  assert.match(text(), /GET summary 200/);
  await app.eval('loadPBP()');
  assert.match(text(), /GET status 200/, 'the open report follows new requests');
  assert.match(text(), /TICK lite (changed|no change) · \d+ plays/);
  app.$('#diagCopy').click();
  await app.settle(() => app.$('#diagMsg').textContent === 'Copied');
  assert.match(copied, /--- log, oldest first/);
  assert.match(copied, /requests: \d+ ok · 0 failed/);
});

// ---------------------------------------------------------------- installed / home-screen app: suspension, reload, old code
test('a page that was suspended (its heartbeat ran late) refreshes itself when it wakes up', async () => {
  const app = await gameApp();
  app.eval('net.lastBeat = Date.now() - 120000; net.lastResume = 0');
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard') && /refreshing after the suspension/.test(app.eval('diagReport()')), 3000);
  const report = app.eval('diagReport()');
  assert.match(report, /page was suspended for 1[12]\ds \(no timers ran\)/);
  assert.match(report, /suspensions 1 \(last 1[12]\ds\)/);
  assert.ok(app.calls.some(c => c.key === 'core:status:' + G || c.key === 'summary:' + G), 'the game was refreshed too');
});

test('a suspension right after a normal resume does not refresh twice', async () => {
  const app = await gameApp();
  app.eval('net.lastBeat = Date.now() - 120000; net.lastResume = Date.now()');     // visibilitychange already refreshed a moment ago
  await app.settle(() => /page was suspended/.test(app.eval('diagReport()')), 3000);
  assert.equal(app.calls.length, 0);
  // hidden pages are not counted: browsers throttle their timers on purpose
  const hidden = await gameApp();
  Object.defineProperty(hidden.document, 'hidden', { value: true, configurable: true });
  hidden.eval('net.lastBeat = Date.now() - 120000');
  await sleep(1300);
  assert.equal(hidden.eval('net.suspends'), 0);
});

test('window focus and the browser’s resume event refresh only when nothing has succeeded for a while', async () => {
  const app = await gameApp();
  const fire = (target, type) => target.dispatchEvent(new app.window.Event(type));
  fire(app.window, 'focus');                                                       // data is fresh: nothing to do
  assert.equal(app.calls.length, 0);
  app.eval('net.lastOk = Date.now() - 60000; net.lastResume = 0');
  fire(app.window, 'focus');
  assert.match(app.eval('diagReport()'), /window focused: refreshing/);
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard'));
  app.calls.length = 0;
  app.eval('net.lastOk = Date.now() - 60000');                                     // but not again within 30 s
  fire(app.window, 'focus'); fire(app.document, 'resume');
  assert.equal(app.calls.length, 0);
  app.eval('net.lastResume = 0');
  fire(app.document, 'resume');
  assert.match(app.eval('diagReport()'), /page resumed after being frozen: refreshing/);
  fire(app.document, 'freeze');
  assert.match(app.eval('diagReport()'), /page frozen by the browser/);
  // a finished game with nothing live anywhere is left alone
  const done = await boot({ hash: '#g=401910029', routes: { ...defaultRoutes(), scoreboard: { ...fixture('scoreboard'), events: fixture('scoreboard').events.filter(e => e.status.type.state === 'post') } } });
  await done.settle(() => done.$('#status').textContent === 'Final.');
  done.calls.length = 0;
  done.eval('net.lastOk = Date.now() - 60000; net.lastResume = 0');
  done.window.dispatchEvent(new done.window.Event('focus'));
  assert.equal(done.calls.length, 0);
});

test('a long-lived page notices a newer version of itself and offers a reload', async () => {
  let html = '<html><body>version 1</body></html>';
  const app = await gameApp({ routes: { ...defaultRoutes(), page: () => html } });
  await app.settle(() => app.eval('code.hash') !== '');
  assert.equal(app.pageCalls[0].opts.cache, 'force-cache', 'at load: what is cached, no extra download');
  assert.equal(app.$('#update').hidden, true);
  assert.equal(app.pageCalls.length, 1, 'no further requests while nothing is due');
  await app.eval('checkForUpdate(true)');                                          // unchanged: stays quiet
  assert.equal(app.$('#update').hidden, true);
  assert.equal(app.pageCalls.at(-1).opts.cache, 'no-cache', 'revalidates with the server');
  html = '<html><body>version 2</body></html>';
  await app.eval('checkForUpdate(true)');
  assert.equal(app.$('#update').hidden, false);
  assert.match(app.$('#update').textContent, /newer version/);
  assert.match(app.eval('diagReport()'), /NEW VERSION of this page is available/);
  assert.match(app.eval('diagReport()'), /code [0-9a-f]{8} \(newer version available\)/);
  app.eval('reloadApp = () => { window.__reloads = (window.__reloads || 0) + 1; }');
  app.$('#updateBtn').click();
  assert.equal(app.window.__reloads, 1);
  const n = app.pageCalls.length;
  await app.eval('checkForUpdate(true)');
  assert.equal(app.pageCalls.length, n, 'once it has noticed, it stops asking');
});

test('version checks are rate limited and never break the page if the check fails', async () => {
  const app = await gameApp();                                                     // no `page` route: the page cannot read itself
  await sleep(50);
  assert.equal(app.eval('code.hash'), '');
  await app.eval('checkForUpdate(true)');
  assert.equal(app.$('#update').hidden, true);
  const pages = await gameApp({ routes: { ...defaultRoutes(), page: 'same' } });
  await pages.settle(() => pages.eval('code.hash') !== '');
  const before = pages.pageCalls.length;
  await pages.eval('checkForUpdate()');                                            // first check is due...
  await pages.eval('checkForUpdate()');                                            // ...the second is within NET.updateMs
  assert.equal(pages.pageCalls.length - before, 1);
});

test('the settings panel has a Reload button for apps without one', async () => {
  const app = await gameApp();
  app.eval('reloadApp = () => { window.__reloads = (window.__reloads || 0) + 1; }');
  app.$('#gear').click();
  assert.equal(app.$('#setReload').textContent, '↻ Reload');
  app.$('#setReload').click();
  assert.equal(app.window.__reloads, 1);
});

test('diagnostics say how the app is running: installed or in a tab, how it was opened, how old, which code', async () => {
  const app = await gameApp();
  assert.match(app.eval('diagReport()'), /app: display unknown · opened by \S+ · page age \d+ min · code \? · suspensions 0\n/);
  app.window.matchMedia = q => ({ matches: /standalone/.test(q), addEventListener() {} });
  Object.defineProperty(app.document, 'referrer', { value: 'android-app://com.vivaldi.browser', configurable: true });
  assert.match(app.eval('diagReport()'), /app: display standalone · opened by \S+ from the installed app/);
});
