// Season Players table: values as percentiles or z-scores among the qualified players. Expected numbers come from the raw player-game rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs, PCOLS } from '../scripts/build-season.mjs';

const S = emptyState(2027);
for (const [id, day] of [['401910029', '2026-11-22'], ['401910030', '2026-11-22'], ['401910031', '2026-11-21'], ['401910032', '2026-11-20'], ['401910033', '2026-11-19']]) addGame(S, fixture('summary-' + id), day, id);
S.through = '2026-11-22';
const files = outputs(S, '2026-11-23T11:40:00Z');
const routes = () => ({ ...defaultRoutes(), ...Object.fromEntries(Object.entries(files).map(([k, v]) => ['data:' + k, v])) });
const rows = S.rows.map(r => Object.fromEntries(PCOLS.map((c, i) => [c, r[i]])));
const name = o => S.players[o.p][1];
const heads = app => Array.from(app.$$('#seasonTable thead th'), th => th.textContent);
const cell = (app, tr, h) => tr.children[heads(app).indexOf(h)].textContent;
const ready = app => app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
const pct = (vals, x) => (100 * (vals.filter(v => v < x).length + vals.filter(v => v <= x).length)) / (2 * vals.length);   // mid-rank percentile

test('Percentile: each player’s points (one game each here) as a mid-rank percentile of all qualified players', async () => {
  const app = await boot({ hash: '#v=season&all=1&sd=pct', routes: routes() });
  await ready(app);
  assert.equal(app.$('#seasonDist button[aria-pressed=true]').textContent, 'Percentile');
  const pts = rows.map(o => o.pts), byName = new Map(rows.map(o => [name(o), o]));
  const trs = Array.from(app.$$('#seasonTable tbody tr'));
  assert.equal(trs.length, rows.length);
  for (const tr of trs) {
    const o = byName.get(tr.querySelector('a').textContent);
    assert.equal(cell(app, tr, 'PTS'), String(Math.round(pct(pts, o.pts))), name(o));
    assert.equal(cell(app, tr, 'GP'), '1', 'games played stays a count');
    assert.match(tr.children[heads(app).indexOf('PTS')].getAttribute('style'), /--p:\s*\d+%/);
  }
  assert.match(app.$('#seasonStatus').textContent, new RegExp('percentiles among ' + rows.length + ' qualified players'));
  const first = trs[0], last = trs[trs.length - 1];
  assert.ok(+cell(app, first, 'PTS') >= +cell(app, last, 'PTS'), 'sorted by percentile, highest first');
});

test('turnovers are inverted in percentile mode (99 = fewest) and sort that way; z-scores are signed standard deviations', async () => {
  const app = await boot({ hash: '#v=season&all=1&sd=pct&sort=tov', routes: routes() });
  await ready(app);
  const tov = rows.map(o => o.tov), byName = new Map(rows.map(o => [name(o), o]));
  const trs = Array.from(app.$$('#seasonTable tbody tr'));
  for (const tr of trs) { const o = byName.get(tr.querySelector('a').textContent); assert.equal(cell(app, tr, 'TO'), String(Math.round(100 - pct(tov, o.tov))), name(o)); }
  const vals = trs.map(tr => +cell(app, tr, 'TO'));
  assert.deepEqual(vals, vals.slice().sort((a, b) => b - a), 'highest percentile (fewest turnovers) first');
  const z = await boot({ hash: '#v=season&all=1&sd=z', routes: routes() });
  await ready(z);
  const mean = rows.reduce((a, o) => a + o.pts, 0) / rows.length, sd = Math.sqrt(rows.reduce((a, o) => a + (o.pts - mean) ** 2, 0) / rows.length);
  const tr = z.$$('#seasonTable tbody tr')[0], o = byName.get(tr.querySelector('a').textContent);
  const want = (o.pts - mean) / sd;
  assert.equal(cell(z, tr, 'PTS'), (want < 0 ? '−' : '+') + Math.abs(want).toFixed(1));
});

test('the distribution switch is in the URL only when not Values, works with Per 36 and Advanced, and ignores the team filter for the population', async () => {
  const app = await boot({ hash: '#v=season&all=1', routes: routes() });
  await ready(app);
  assert.deepEqual(Array.from(app.$$('#seasonDist button'), b => b.textContent), ['Values', 'Percentile', 'Z-score']);
  assert.doesNotMatch(app.window.location.hash, /sd=/);
  app.$$('#seasonDist button')[1].click();
  await app.settle(() => /sd=pct/.test(app.window.location.hash));
  app.$$('#seasonSet button')[2].click();
  await app.settle(() => /sc=adv/.test(app.window.location.hash));
  assert.match(app.window.location.hash, /sd=pct/);
  app.$$('#seasonDist button')[0].click();
  await app.settle(() => !/sd=/.test(app.window.location.hash));
  const one = rows.find(o => o.pts >= 20);
  const tname = S.teams[one.t];
  const all = await boot({ hash: '#v=season&all=1&sd=pct', routes: routes() });
  await ready(all);
  const full = Object.fromEntries(Array.from(all.$$('#seasonTable tbody tr'), tr => [tr.querySelector('a').textContent, cell(all, tr, 'PTS')]));
  const filtered = await boot({ hash: '#v=season&all=1&sd=pct&team=' + tname, routes: routes() });
  await ready(filtered);
  for (const tr of filtered.$$('#seasonTable tbody tr')) assert.equal(cell(filtered, tr, 'PTS'), full[tr.querySelector('a').textContent], 'same percentile with or without the team filter');
  const other = await boot({ hash: '#v=season&s=pg&sd=pct', routes: routes() });
  await other.settle(() => other.$$('#seasonTable tbody tr').length > 0);
  assert.equal(other.$('#seasonDist').hidden, true);
});
