// A service worker registered by another page on the same origin (e.g. the site root's PWA theme, scope "/") controls this
// app too. A cache-first one serves weeks-old copies of the page and frozen ESPN responses. The page removes such workers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './harness.js';

const ROOT_SW = { scope: 'https://nsanders.me/', script: 'https://nsanders.me/sw.min.js' };
const NOTE = 'Removed a service worker from this website that was serving out-of-date copies of this app.';

test('a worker covering the app is removed, its caches cleared, and the page reloads once before loading any data', async () => {
  const app = await boot({ hash: '', sw: { regs: [ROOT_SW], controlled: true, caches: ['chirpy-1796849276', 'other'] } });
  await app.settle(() => app.reloads() === 1);
  assert.deepEqual(app.swLog.unregistered, ['https://nsanders.me/']);
  assert.deepEqual(app.swLog.deleted, ['chirpy-1796849276', 'other']);
  assert.equal(app.window.sessionStorage.getItem('nbapbp.swreload'), '1');
  assert.equal(app.window.sessionStorage.getItem('nbapbp.swnote'), NOTE, 'saved for the page that loads after the reload');
  assert.equal(app.calls.length, 0, 'no ESPN requests were made through the old worker');
  assert.match(app.eval('diagReport()'), /service workers: REMOVED https:\/\/nsanders\.me\/ -> https:\/\/nsanders\.me\/sw\.min\.js · cleared caches: chirpy-1796849276, other · it served this page/);
  assert.match(app.eval('diagReport()'), /SERVICE WORKER covers this app/);
  assert.match(app.eval('diagReport()'), /reloading once to leave its control/);
});

test('after that reload the page loads normally and tells the user once what was removed', async () => {
  const app = await boot({ hash: '', session: { 'nbapbp.swreload': '1', 'nbapbp.swnote': NOTE }, sw: { regs: [], controlled: false } });
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard'));
  assert.equal(app.$('#note').hidden, false);
  assert.equal(app.$('#note span').textContent, NOTE);
  assert.equal(app.window.sessionStorage.getItem('nbapbp.swnote'), null, 'shown once');
  app.$('#note button').click();
  assert.equal(app.$('#note').hidden, true);
  assert.match(app.eval('diagReport()'), /service workers: none cover this page/);
  assert.equal(app.reloads(), 0);
});

test('a registered worker that did not serve this page (after a forced reload) is removed without a reload', async () => {
  const app = await boot({ hash: '', sw: { regs: [ROOT_SW], controlled: false, caches: ['chirpy-1'] } });
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard'));
  assert.deepEqual(app.swLog.unregistered, ['https://nsanders.me/']);
  assert.deepEqual(app.swLog.deleted, ['chirpy-1']);
  assert.equal(app.reloads(), 0, 'the page is not under its control, so nothing to leave');
  assert.equal(app.$('#note').hidden, false);
  assert.doesNotMatch(app.eval('diagReport()'), /it served this page/);
});

test('workers whose scope does not cover the app are left alone', async () => {
  const other = { scope: 'https://nsanders.me/other-app/', script: 'https://nsanders.me/other-app/sw.js' };
  const app = await boot({ hash: '', sw: { regs: [other], controlled: false, caches: ['theirs'] } });
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard'));
  assert.deepEqual(app.swLog.unregistered, []);
  assert.deepEqual(app.swLog.deleted, []);
  assert.equal(app.$('#note').hidden, true);
  assert.equal(app.reloads(), 0);
});

test('a project-scoped worker (scope = this app) is also removed', async () => {
  const mine = { scope: 'https://nsanders.me/nba-gameday/', script: 'https://nsanders.me/nba-gameday/sw.js' };
  const app = await boot({ hash: '', sw: { regs: [mine], controlled: true } });
  await app.settle(() => app.reloads() === 1);
  assert.deepEqual(app.swLog.unregistered, ['https://nsanders.me/nba-gameday/']);
});

test('never a reload loop: a second pass in the same tab session removes but does not reload again', async () => {
  const app = await boot({ hash: '', session: { 'nbapbp.swreload': '1' }, sw: { regs: [ROOT_SW], controlled: true } });
  await app.settle(() => app.calls.some(c => c.key === 'scoreboard'));
  assert.equal(app.reloads(), 0);
  assert.match(app.eval('diagReport()'), /still under its control after a reload; not reloading again/);
  assert.equal(app.$('#note').hidden, false);
});

test('browsers without the service worker API, or where it fails, load normally', async () => {
  const none = await boot({ hash: '' });                                         // jsdom has no navigator.serviceWorker
  await none.settle(() => none.calls.some(c => c.key === 'scoreboard'));
  assert.match(none.eval('diagReport()'), /service workers: none cover this page/);
  const broken = await boot({ hash: '', sw: { error: 'denied', regs: [], controlled: true } });   // the API exists but refuses
  await broken.settle(() => broken.calls.some(c => c.key === 'scoreboard'));
  assert.equal(broken.reloads(), 0);
  assert.match(broken.eval('diagReport()'), /service worker check failed: denied/);
});
