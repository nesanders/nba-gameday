// Season "Per game" tab column sets: Per game, Per 36 and Advanced, all computed in the page from season-players.json totals.
// Expected values are recomputed here from the raw player-game rows.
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
const T = new Map();
for (const o of rows) {
  const a = T.get(o.p) || { gp: 0 };
  a.gp++;
  for (const k of ['min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf']) a[k] = (a[k] || 0) + o[k];
  T.set(o.p, a);
}
const name = p => S.players[p][1];
const byName = new Map([...T].map(([p, a]) => [name(p), a]));
const heads = app => Array.from(app.$$('#seasonTable thead th'), th => th.textContent);
const cellOf = (app, tr, h) => tr.children[heads(app).indexOf(h)].textContent;
const rowsOf = app => Array.from(app.$$('#seasonTable tbody tr'));
const ready = app => app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
const MIN = 20, SHOTS = 6, TOV = 2;                       // every fixture player appears in one game, so the real thresholds (100 min, 50 shots, 10 TO) rank nobody
const lower = app => app.eval(`Object.assign(SEASON_MINS, { per36: ${MIN}, shots: ${SHOTS}, tov: ${TOV} })`);

test('Per 36: rates per 36 minutes from the season totals, 100+ minutes to rank, sorted by points per 36 by default', async () => {
  const app = await boot({ hash: '#v=season&all=1&sc=p36', routes: routes() });
  await ready(app);
  assert.equal(app.eval('SEASON_MINS.per36'), 100, 'real threshold');
  lower(app); app.eval('loadSeason()'); await ready(app);
  assert.deepEqual(heads(app), ['Player', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TO', '3PM', 'FGA']);
  assert.equal(app.$('#seasonSet button[aria-pressed=true]').textContent, 'Per 36');
  assert.equal(app.$('#seasonTable th[aria-sort]').textContent, 'PTS');
  const trs = rowsOf(app);
  const eligible = [...byName].filter(([, a]) => a.min >= MIN);
  assert.ok(eligible.length >= 5);
  const ranked = trs.filter(tr => cellOf(app, tr, 'PTS') !== '');
  assert.equal(ranked.length, eligible.length, 'only players over the minutes threshold have a value');
  let prev = Infinity;
  for (const tr of ranked) {
    const a = byName.get(tr.querySelector('a').textContent);
    const f = (v) => ((36 * v) / a.min).toFixed(1);
    assert.equal(cellOf(app, tr, 'PTS'), f(a.pts));
    assert.equal(cellOf(app, tr, 'REB'), f(a.orb + a.drb));
    assert.equal(cellOf(app, tr, 'AST'), f(a.ast));
    assert.equal(cellOf(app, tr, 'TO'), f(a.tov));
    assert.equal(cellOf(app, tr, '3PM'), f(a.tpm));
    const v = +cellOf(app, tr, 'PTS'); assert.ok(v <= prev); prev = v;
  }
  assert.match(app.$('#seasonStatus').textContent, /highest PTS first/);
});

test('Advanced: TS%, eFG%, 3PAr, FTr, AST/TO and per-game attempts, rebounds, stocks and fouls', async () => {
  const app = await boot({ hash: '#v=season&all=1&sc=adv', routes: routes() });
  await ready(app);
  lower(app); app.eval('loadSeason()'); await ready(app);
  assert.deepEqual(heads(app), ['Player', 'GP', 'MIN', 'TS%', 'eFG%', '3PAr', 'FTr', 'AST/TO', 'FGA', '3PA', 'FTA', 'OREB', 'DREB', 'STL+BLK', 'PF', 'DD', 'TD']);
  assert.equal(app.$('#seasonTable th[aria-sort]').textContent, 'TS%');
  let checked = 0;
  for (const tr of rowsOf(app)) {
    const a = byName.get(tr.querySelector('a').textContent);
    assert.equal(cellOf(app, tr, 'TS%'), a.fga + a.fta ? ((100 * a.pts) / (2 * (a.fga + 0.44 * a.fta))).toFixed(1) : '');
    assert.equal(cellOf(app, tr, 'eFG%'), a.fga >= SHOTS ? ((100 * (a.fgm + 0.5 * a.tpm)) / a.fga).toFixed(1) : '');
    assert.equal(cellOf(app, tr, '3PAr'), a.fga >= SHOTS ? (a.tpa / a.fga).toFixed(2) : '');
    assert.equal(cellOf(app, tr, 'FTr'), a.fga >= SHOTS ? (a.fta / a.fga).toFixed(2) : '');
    assert.equal(cellOf(app, tr, 'AST/TO'), a.min >= MIN && a.tov >= TOV ? (a.ast / a.tov).toFixed(2) : '');
    assert.equal(cellOf(app, tr, 'FGA'), (a.fga / a.gp).toFixed(1));
    assert.equal(cellOf(app, tr, 'OREB'), (a.orb / a.gp).toFixed(1));
    assert.equal(cellOf(app, tr, 'STL+BLK'), ((a.stl + a.blk) / a.gp).toFixed(1));
    assert.equal(cellOf(app, tr, 'PF'), (a.pf / a.gp).toFixed(1));
    checked++;
  }
  assert.ok(checked > 20);
});

test('the column set is in the URL (only when not the default) and a sort the set lacks falls back to its default', async () => {
  const app = await boot({ hash: '#v=season&all=1', routes: routes() });
  await ready(app);
  assert.doesNotMatch(app.window.location.hash, /sc=/);
  assert.deepEqual(Array.from(app.$$('#seasonSet button'), b => b.textContent), ['Per game', 'Per 36', 'Advanced']);
  app.$$('#seasonSet button')[2].click();
  await app.settle(() => /sc=adv/.test(app.window.location.hash));
  assert.equal(app.$('#seasonTable th[aria-sort]').textContent, 'TS%', 'PTS is not in this set: the sort moves to the set default');
  app.$$('#seasonTable thead th').find(th => th.textContent === 'AST/TO').click();
  await app.settle(() => /sort=atr/.test(app.window.location.hash));
  app.$$('#seasonSet button')[1].click();
  await app.settle(() => /sc=p36/.test(app.window.location.hash));
  assert.doesNotMatch(app.window.location.hash, /sort=atr/);
  app.$$('#seasonSet button')[0].click();
  await app.settle(() => !/sc=/.test(app.window.location.hash));
  const back = await boot({ hash: '#v=season&sc=adv&sort=tov36', routes: routes() });     // a sort from another set is ignored
  await ready(back);
  assert.equal(back.$('#seasonTable th[aria-sort]').textContent, 'TS%');
  const other = await boot({ hash: '#v=season&s=pg', routes: routes() });
  await other.settle(() => other.$$('#seasonTable tbody tr').length > 0);
  assert.equal(other.$('#seasonSet').hidden, true, 'the set switch belongs to the Per game tab only');
});

test('Advanced: double-doubles and triple-doubles are season totals counted from the player-game rows', async () => {
  const cats = o => [o.pts, o.orb + o.drb, o.ast, o.stl, o.blk].filter(v => v >= 10).length;
  const dd = new Map(), td = new Map();
  for (const o of rows) { dd.set(o.p, (dd.get(o.p) || 0) + (cats(o) >= 2 ? 1 : 0)); td.set(o.p, (td.get(o.p) || 0) + (cats(o) >= 3 ? 1 : 0)); }
  const app = await boot({ hash: '#v=season&all=1&sc=adv&sort=dd', routes: routes() });
  await ready(app);
  const byName = new Map(rows.map(o => [S.players[o.p][1], o.p]));
  let withDD = 0;
  for (const tr of rowsOf(app)) {
    const p = byName.get(tr.querySelector('a').textContent);
    assert.equal(cellOf(app, tr, 'DD'), String(dd.get(p)));
    assert.equal(cellOf(app, tr, 'TD'), String(td.get(p)));
    if (dd.get(p)) withDD++;
  }
  assert.ok(withDD > 0, 'the fixtures contain double-doubles');
  assert.equal(app.$('#seasonTable th[aria-sort]').textContent, 'DD');
  const first = rowsOf(app)[0];
  assert.ok(+cellOf(app, first, 'DD') >= 1, 'sorted highest first');
});
