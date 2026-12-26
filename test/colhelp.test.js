// Column definitions on touch screens: press and hold a header for a bubble, or the (i) button for the full list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs } from '../scripts/build-season.mjs';

const S = emptyState(2027);
for (const [id, day] of [['401910029', '2026-11-22'], ['401910030', '2026-11-22']]) addGame(S, fixture('summary-' + id), day, id);
S.through = '2026-11-22';
const files = outputs(S, '2026-11-23T11:40:00Z');
const routes = () => ({ ...defaultRoutes(), ...Object.fromEntries(Object.entries(files).map(([k, v]) => ['data:' + k, v])) });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const press = (app, el, type, extra = {}) => {
  const e = new app.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: 10, ...extra });
  Object.defineProperty(e, 'pointerType', { value: extra.pointerType || 'touch' });
  el.dispatchEvent(e);
};
const th = (app, label, sel = '#box thead') => Array.from(app.$$(sel + ' th')).find(t => t.textContent === label);

test('press and hold a box score header: a bubble with the definition, and the release does not sort', async () => {
  const app = await boot({ hash: '#g=401910029&t=box' });
  await app.settle(() => app.$$('#box thead th').length > 0);
  app.eval('HELP.pressMs = 20');
  const h = th(app, 'GmSc'), before = app.window.location.hash;
  const def = h.title.replace(' · click to sort', '');
  assert.match(def, /Game Score/);
  press(app, h, 'pointerdown');
  await sleep(60);
  assert.equal(app.$('#tip').hidden, false);
  assert.equal(app.$('#tip').textContent, def);
  press(app, h, 'pointerup');
  h.click();                                                          // what the browser sends after the release
  assert.equal(app.window.location.hash, before, 'no sort');
  assert.equal(app.$('#box th[aria-sort]').textContent, 'GS', 'sort unchanged');
  await sleep(10);
  h.click();                                                          // a later plain tap still sorts
  assert.equal(app.$('#box th[aria-sort]').textContent, 'GmSc');
});

test('a quick tap, a drag, or a mouse never shows the bubble', async () => {
  const app = await boot({ hash: '#g=401910029&t=box' });
  await app.settle(() => app.$$('#box thead th').length > 0);
  app.eval('HELP.pressMs = 40');
  const h = th(app, 'REB');
  press(app, h, 'pointerdown'); press(app, h, 'pointerup');
  await sleep(80);
  assert.equal(app.$('#tip').hidden, true, 'tap');
  press(app, h, 'pointerdown'); press(app, h, 'pointermove', { clientX: 60 });
  await sleep(80);
  assert.equal(app.$('#tip').hidden, true, 'drag');
  press(app, h, 'pointerdown', { pointerType: 'mouse' });
  await sleep(80);
  assert.equal(app.$('#tip').hidden, true, 'mouse (it has hover titles)');
  press(app, h, 'pointerup');
});

test('the bubble goes away on the next touch', async () => {
  const app = await boot({ hash: '#g=401910029&t=box' });
  await app.settle(() => app.$$('#box thead th').length > 0);
  app.eval('HELP.pressMs = 10');
  press(app, th(app, 'AST'), 'pointerdown');
  await sleep(40);
  assert.equal(app.$('#tip').hidden, false);
  press(app, app.$('#box'), 'pointerdown');
  assert.equal(app.$('#tip').hidden, true);
});

test('the (i) button lists every column of the table beside it', async () => {
  const app = await boot({ hash: '#g=401910029&t=box' });
  await app.settle(() => app.$$('#box thead th').length > 0);
  assert.equal(app.$('#glossary').hidden, true);
  app.$('[data-help="#box"]').click();
  assert.equal(app.$('#glossary').hidden, false);
  const got = Array.from(app.$$('#glBody dt'), (dt, i) => dt.textContent + ' = ' + app.$$('#glBody dd')[i].textContent);
  const want = [...new Set(Array.from(app.$$('#box th[title]')).filter(t => t.textContent !== 'Player').map(t => [t.textContent, t.title.replace(/(?: · )?click to sort$/, '')]).filter(([, d]) => d).map(([l, d]) => l + ' = ' + d))];
  assert.ok(want.length >= 15, 'box and team ratings columns');
  assert.deepEqual(got, want, 'every distinct definition once, in table order');
  assert.ok(!got.some(d => /click to sort/.test(d)));
  app.$('#glClose').click();
  assert.equal(app.$('#glossary').hidden, true);
  app.$('[data-help="#box"]').click();
  app.window.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(app.$('#glossary').hidden, true);
  app.$('[data-help="#box"]').click();
  app.$('#glossary').click();
  assert.equal(app.$('#glossary').hidden, true, 'backdrop closes it');
});

test('Season and Standings have the button too, and Escape closes the glossary before a player card', async () => {
  const season = await boot({ hash: '#v=season', routes: routes() });
  await season.settle(() => season.$$('#seasonTable thead th').length > 0);
  season.$('[data-help="#seasonTable"]').click();
  const labels = Array.from(season.$$('#glBody dt'), d => d.textContent);
  assert.ok(['GP', 'PTS', 'TS%', 'GmSc'].every(l => labels.includes(l)), labels.join());
  assert.match(season.$$('#glBody dd')[labels.indexOf('TS%')].textContent, /^True shooting %: PTS \/ \(2 × \(FGA \+ 0\.44 × FTA\)\)/);
  const stand = await boot({ hash: '#v=standings' });
  await stand.settle(() => stand.$$('#standTable thead th').length > 0);
  stand.$('[data-help="#standTable"]').click();
  assert.deepEqual(Array.from(stand.$$('#glBody dt'), d => d.textContent).slice(0, 3), ['W-L', 'PCT', 'GB']);
  assert.equal(stand.$$('#glBody dd')[2].textContent, 'Games behind the leader');
});
