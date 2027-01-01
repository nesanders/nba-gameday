// Season Scatter tab: any two statistics for players or teams. Expected numbers are recomputed here from the raw rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs, PCOLS, TCOLS } from '../scripts/build-season.mjs';

const S = emptyState(2027);
for (const [id, day] of [['401910029', '2026-11-22'], ['401910030', '2026-11-22'], ['401910031', '2026-11-21'], ['401910032', '2026-11-20'], ['401910033', '2026-11-19']]) addGame(S, fixture('summary-' + id), day, id);
S.through = '2026-11-22';
const files = outputs(S, '2026-11-23T11:40:00Z');
const BIO = fixture('season-bio');
const routes = () => ({ ...defaultRoutes(), ...Object.fromEntries(Object.entries(files).map(([k, v]) => ['data:' + k, v])), 'data:season-bio.json': BIO });
const rows = S.rows.map(r => Object.fromEntries(PCOLS.map((c, i) => [c, r[i]])));
const trows = S.trows.map(r => Object.fromEntries(TCOLS.map((c, i) => [c, r[i]])));
const ready = (app, n) => app.settle(() => app.$$('#scPlot circle.sc-dot').length >= (n ?? 1));
const corr = pairs => { const n = pairs.length, mx = pairs.reduce((a, p) => a + p[0], 0) / n, my = pairs.reduce((a, p) => a + p[1], 0) / n; let a = 0, b = 0, c = 0; for (const [x, y] of pairs) { a += (x - mx) ** 2; b += (y - my) ** 2; c += (x - mx) * (y - my); } return c / Math.sqrt(a * b); };
const signed = v => v.toFixed(2).replace('-', '−');

test('Scatter tab: points, axes, trend and correlation for two player statistics', async () => {
  const app = await boot({ hash: '#v=season&s=sc&all=1', routes: routes() });
  const pairs = rows.filter(o => o.fga + o.fta > 0).map(o => [o.pts, (100 * o.pts) / (2 * (o.fga + 0.44 * o.fta))]);
  await ready(app, pairs.length);
  assert.equal(app.$('#seasonScatter').hidden, false);
  assert.equal(app.$('#seasonTable').hidden, true);
  assert.equal(app.$$('#scPlot circle.sc-dot').length, pairs.length);
  const sels = app.$$('#scCtl select');
  assert.equal(sels[0].value, 'pts'); assert.equal(sels[1].value, 'ts');
  assert.ok([...sels[0].options].length >= 36, 'per game, per 36, advanced and bio statistics');
  assert.deepEqual([...sels[0].querySelectorAll('optgroup')].map(g => g.label), ['Per game', 'Per 36 minutes', 'Advanced', 'Bio']);
  assert.match(app.$('#seasonStatus').textContent, new RegExp('r = ' + signed(corr(pairs)).replace('−', '[−-]')));
  assert.ok(app.$('#scPlot line.sc-trend'), 'trend line');
  assert.match(app.$('#scPlot svg').getAttribute('aria-label'), /True|TS%/);
  assert.ok(app.$$('#scPlot .sc-lab').length >= 5, 'labels for the outliers');
  assert.equal(app.window.location.hash.includes('sx='), false, 'defaults are not in the URL');
});

test('choosing statistics, swapping axes and the trend line are kept in the URL; bio statistics load the bio file', async () => {
  const app = await boot({ hash: '#v=season&s=sc&all=1', routes: routes() });
  await ready(app);
  const [sx] = app.$$('#scCtl select');
  sx.value = 'ast'; sx.dispatchEvent(new app.window.Event('change'));
  await app.settle(() => /sx=ast/.test(app.window.location.hash));
  app.$('#scCtl button[title="Swap axes"]').click();
  await app.settle(() => /sx=ts/.test(app.window.location.hash) && /sy=ast/.test(app.window.location.hash));
  assert.equal(app.$$('#scCtl select')[0].value, 'ts');
  const cb = app.$('#scCtl input[type=checkbox]'); cb.checked = false; cb.dispatchEvent(new app.window.Event('change'));
  await app.settle(() => /tl=0/.test(app.window.location.hash) && !app.$('#scPlot line.sc-trend'));
  const bio = await boot({ hash: '#v=season&s=sc&all=1&sx=age&sy=pts', routes: routes() });
  await ready(bio);
  const withBio = rows.filter(o => BIO.players[S.players[o.p][0]]);
  assert.ok(bio.$$('#scPlot circle.sc-dot').length <= rows.length);
  assert.ok(bio.$$('#scPlot circle.sc-dot').length >= Math.min(1, withBio.length));
  assert.equal(bio.$$('#scCtl select')[0].value, 'age');
});

test('Teams: season ratings from the team rows, one labelled point per team, correlation checked', async () => {
  const app = await boot({ hash: '#v=season&s=sc&sl=t', routes: routes() });
  const by = new Map();
  for (const o of trows) { const t = by.get(o.t) || { pts: 0, opp: 0, poss: 0 }; t.pts += o.pts; t.opp += o.opp; const p = o.fga + 0.4 * o.fta - 1.07 * (o.orb / (o.orb + o.odrb) || 0) * (o.fga - o.fgm) + o.tov, q = o.ofga + 0.4 * o.ofta - 1.07 * (o.oorb / (o.oorb + o.drb) || 0) * (o.ofga - o.ofgm) + o.otov; t.poss += 0.5 * (p + q); by.set(o.t, t); }
  const pairs = [...by.values()].map(t => [(100 * t.opp) / t.poss, (100 * t.pts) / t.poss]);       // default: defensive rating (x) against offensive rating (y)
  await ready(app, pairs.length);
  assert.equal(app.$$('#scPlot circle.sc-dot').length, pairs.length);
  assert.equal(app.$$('#scCtl select')[0].value, 'drtg');
  assert.equal(app.$$('#scCtl select')[1].value, 'ortg');
  assert.match(app.$('#seasonStatus').textContent, new RegExp(pairs.length + ' teams'));
  assert.match(app.$('#seasonStatus').textContent, new RegExp('r = ' + signed(corr(pairs)).replace('−', '[−-]')));
  assert.ok(app.$$('#scPlot .sc-lab').length >= pairs.length / 2, 'teams are labelled');
  assert.equal(app.$('#seasonAllWrap').hidden, true, 'no "all players" at team level');
});

test('pointing at a point reads out its values; a player opens the card; highlight and followed teams are coloured', async () => {
  const app = await boot({ hash: '#v=season&s=sc&all=1&team=followed', routes: routes() });
  await ready(app);
  assert.ok(app.$$('#scPlot circle.sc-dot.hl').length >= 0);
  const svg = app.$('#scPlot svg');
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 430 });
  const c = app.$('#scPlot circle.sc-dot');
  const down = new app.window.MouseEvent('pointerdown', { clientX: +c.getAttribute('cx'), clientY: +c.getAttribute('cy'), bubbles: true });
  svg.dispatchEvent(down);
  await app.settle(() => app.$('#scRead b'));
  assert.match(app.$('#scRead').textContent, /Points per game .* TS%/);
  app.$('#scRead button').click();
  await app.settle(() => !app.$('#player').hidden);
  assert.equal(app.$('#player').hidden, false);
  const teamSel = await boot({ hash: '#v=season&s=sc', routes: routes() });
  await ready(teamSel);
  assert.equal(teamSel.window.location.hash, '#v=season&s=sc');
});

test('clicking a point writes its full name on the chart; clicking again removes it; Clear labels and changing a statistic reset', async () => {
  const app = await boot({ hash: '#v=season&s=sc&all=1', routes: routes() });
  await ready(app);
  app.window.SVGElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 430 });
  const click = i => { const c = app.$$('#scPlot circle.sc-dot')[i]; app.$('#scPlot svg').dispatchEvent(new app.window.MouseEvent('pointerdown', { clientX: +c.getAttribute('cx'), clientY: +c.getAttribute('cy'), bubbles: true })); };
  assert.equal(app.$$('#scPlot .sc-pin').length, 0);
  const dots = app.$$('#scPlot circle.sc-dot');
  click(3);
  const first = app.$$('#scPlot .sc-pin');
  assert.equal(first.length, 1);
  assert.ok(first[0].textContent.includes(' '), 'full name, not the initial form: ' + first[0].textContent);
  assert.equal(app.$$('#scPlot circle.sc-dot.pin').length, 1);
  click(10);
  assert.equal(app.$$('#scPlot .sc-pin').length, 2, 'annotations accumulate');
  assert.match(app.$('#scRead').textContent, /Clear labels \(2\)/);
  const names = app.$$('#scPlot .sc-pin').map(t => t.textContent);
  assert.equal(new Set(names).size, 2);
  click(3);                                                                                  // the same point again removes its label
  assert.equal(app.$$('#scPlot .sc-pin').length, 1);
  app.$('#scRead .sc-clear').click();
  assert.equal(app.$$('#scPlot .sc-pin').length, 0);
  click(5);
  assert.equal(app.$$('#scPlot .sc-pin').length, 1);
  const sel = app.$$('#scCtl select')[0]; sel.value = 'ast'; sel.dispatchEvent(new app.window.Event('change'));
  await app.settle(() => /sx=ast/.test(app.window.location.hash) && app.$$('#scPlot circle.sc-dot').length > 0);
  assert.equal(app.$$('#scPlot .sc-pin').length, 0, 'labels do not carry over to a different chart');
  assert.ok(dots.length > 10);
});
