// Season filters: home/away, starters/bench, minutes (they change which games count) and position, height, age, experience
// (they pick players). Expected numbers are recomputed here from the raw player-game rows, not from the page's own code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs, PCOLS, SCOLS, bioRow, bioPlan, BIO_REFRESH_DAYS } from '../scripts/build-season.mjs';

const GAMES = [['401910029', '2026-11-22'], ['401910030', '2026-11-22'], ['401910031', '2026-11-21'], ['401910032', '2026-11-20'], ['401910033', '2026-11-19']];
const S = emptyState(2027);
for (const [id, day] of GAMES) addGame(S, fixture('summary-' + id), day, id);
S.through = '2026-11-22';
const files = outputs(S, '2026-11-23T11:40:00Z');
const BIO = fixture('season-bio');
const routes = () => ({ ...defaultRoutes(), ...Object.fromEntries(Object.entries(files).map(([k, v]) => ['data:' + k, v])), 'data:season-bio.json': BIO });
const obj = (cols, r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]));
const rows = S.rows.map(r => obj(PCOLS, r));
const pid = o => S.players[o.p][0], pname = o => S.players[o.p][1];
const cell = (app, tr, h) => tr.children[Array.from(app.$$('#seasonTable thead th')).findIndex(th => th.textContent === h)].textContent;
const names = app => Array.from(app.$$('#seasonTable tbody tr'), tr => tr.querySelector('a').textContent);
const ready = async (app, n) => app.settle(() => app.$$('#seasonTable tbody tr').length > 0 && (!n || app.$$('#seasonTable tbody tr').length === n));
const ageOf = born => Math.floor((Date.now() - Date.parse(born)) / 3.15576e10);

// totals per player over the games that pass `keep`
function expected(keep) {
  const m = new Map();
  for (const o of rows.filter(keep)) {
    const a = m.get(o.p) || { gp: 0, gs: 0, pts: 0, min: 0 };
    a.gp++; a.gs += o.gs; a.pts += o.pts; a.min += o.min; m.set(o.p, a);
  }
  return m;
}
const pickedNames = (m) => [...m.keys()].map(p => S.players[p][1]).sort();

// ---------------------------------------------------------------- builder
test('bios: a roster entry becomes position, height, weight, birth date and experience', () => {
  const [a] = fixture('roster-sample');
  assert.deepEqual(bioRow(a), ['G', 77, 205, '1998-09-02', 8]);
  assert.deepEqual(bioRow({ position: { abbreviation: 'F' }, height: 0, dateOfBirth: null, experience: {} }), ['F', null, null, '', null], 'missing values stay empty');
  assert.equal(bioRow({ experience: { years: 0 } })[4], 0, 'a rookie has 0 years, not "unknown"');
});

test('bios: rosters are refetched when a player is missing or the file is a week old, never otherwise', () => {
  const ids = S.players.map(p => p[0]), all = Object.fromEntries(ids.map(id => [id, ['G', 77, 200, '1999-01-01', 3]]));
  const prev = { season: 2027, updated: '2026-11-20', players: all };
  const day = d => new Date(d + 'T12:00:00Z');
  assert.deepEqual(bioPlan(S, prev, day('2026-11-22')), { have: all, missing: [], due: false });
  assert.equal(bioPlan(S, prev, day('2026-11-27')).due, true, 'a week later the rosters are due');
  const fewer = { ...prev, players: { ...all } };
  delete fewer.players[ids[0]];
  assert.deepEqual(bioPlan(S, fewer, day('2026-11-21')).missing, [ids[0]]);
  assert.equal(bioPlan(S, { ...prev, season: 2026 }, day('2026-11-21')).missing.length, ids.length, 'a new season starts from nothing');
  assert.equal(bioPlan(S, null, day('2026-11-21')).due, true);
});

// ---------------------------------------------------------------- page
test('recomputing season averages from player-game rows reproduces the builder\'s season file', async () => {
  const app = await boot({ hash: '#v=season', routes: routes() });
  await ready(app);
  assert.deepEqual([...app.eval('SEASON_SUMS')], SCOLS.slice(4, -1), 'same sums as the builder');
  const agg = JSON.parse(JSON.stringify(app.eval('aggregatePlayers')(JSON.parse(JSON.stringify(files['season-games.json'])), () => true)));
  const want = files['season-players.json'].rows.map(r => obj(SCOLS, r)).sort((a, b) => a.p - b.p);
  const got = agg.rows.map(({ gpAll, ...o }) => o).sort((a, b) => a.p - b.p);
  assert.deepEqual(got, want);
  assert.deepEqual(agg.teamGames, files['season-players.json'].teamGames);
});

test('home/away, starters/bench and minutes recompute each player\'s games from the full rows', async () => {
  for (const [param, keep, label] of [
    ['vn=a', o => o.home === 0, /away games$/],
    ['vn=h', o => o.home === 1, /home games$/],
    ['rl=s', o => o.gs === 1, /starters$/],
    ['rl=b', o => o.gs === 0, /bench$/],
    ['mn=20', o => o.min >= 20, /20\+ minutes$/],
    ['rl=s&mn=30', o => o.gs === 1 && o.min >= 30, /starters, 30\+ minutes$/],
  ]) {
    const app = await boot({ hash: '#v=season&all=1&' + param, routes: routes() });
    const want = expected(keep);
    await app.settle(() => app.$$('#seasonTable tbody tr').length === want.size);
    assert.ok(app.calls.some(c => /season-games\.json/.test(c.url)), param + ': needs the full rows');
    assert.ok(!app.calls.some(c => /season-bio\.json/.test(c.url)), param + ': no bio needed');
    assert.deepEqual(names(app).sort(), pickedNames(want), param);
    const byName = new Map([...want].map(([p, a]) => [S.players[p][1], a]));
    for (const tr of app.$$('#seasonTable tbody tr')) {
      const a = byName.get(tr.querySelector('a').textContent);
      assert.equal(+cell(app, tr, 'GP'), a.gp, param);
      assert.equal(cell(app, tr, 'PTS'), (Math.round(a.pts / a.gp * 10) / 10).toFixed(1), param);
      assert.equal(cell(app, tr, 'MIN'), (Math.round(a.min / a.gp * 10) / 10).toFixed(1), param);
    }
    assert.match(app.$('#seasonStatus').textContent, label, param);
    assert.equal(app.$('#seasonN').textContent, param.includes('&') ? ' (2)' : ' (1)');
  }
});

test('qualified players are judged on all their games, not just the filtered ones', async () => {
  // a bench-only view still lists the players who qualify overall (everyone played their team\'s only game here)
  const app = await boot({ hash: '#v=season&rl=b', routes: routes() });
  const total = new Map(); rows.forEach(o => total.set(o.p, (total.get(o.p) || 0) + 1));
  const games = S.teams.map((_, t) => S.trows.filter(r => r[1] === t).length);
  const want = [...expected(o => o.gs === 0).keys()].filter(p => total.get(p) >= 0.7 * games[rows.find(o => o.p === p).t]);
  await app.settle(() => app.$$('#seasonTable tbody tr').length === want.length);
  assert.match(app.$('#seasonStatus').textContent, /players \(qualified\) · highest PTS first · bench$/);
});

test('position, height, age and experience pick players from the bio file', async () => {
  const bio = id => BIO.players[id];
  const ids = [...new Set(rows.map(pid))];
  const cases = [
    ['pos=C', id => bio(id)?.[0] === 'C', /centers$/],
    ['pos=G', id => bio(id)?.[0] === 'G', /guards$/],
    ['ht=83%2B', id => bio(id)?.[1] >= 83, /and up$/],
    ['ht=lt76', id => bio(id)?.[1] <= 75, /under 6/],
    ['exp=0', id => bio(id)?.[4] === 0, /rookies$/],
    ['exp=10%2B', id => bio(id)?.[4] >= 10, /10\+ years$/],
    ['age=lt23', id => bio(id) && ageOf(bio(id)[3]) < 23, /under 23$/],
    ['age=31%2B', id => bio(id) && ageOf(bio(id)[3]) >= 31, /31 and over$/],
    ['pos=F&ht=80-82&exp=4-9', id => bio(id)?.[0] === 'F' && bio(id)[1] >= 80 && bio(id)[1] <= 82 && bio(id)[4] >= 4 && bio(id)[4] <= 9, null],
  ];
  for (const [param, ok, label] of cases) {
    const app = await boot({ hash: '#v=season&all=1&' + param, routes: routes() });
    const want = ids.filter(ok).map(id => S.players.find(p => p[0] === id)[1]).sort();
    assert.ok(want.length > 0, param + ' picks someone in the fixtures');
    await app.settle(() => /players/.test(app.$('#seasonStatus').textContent) && app.$$('#seasonTable tbody tr').length === want.length);
    assert.deepEqual(names(app).sort(), want, param);
    assert.ok(app.calls.some(c => /season-bio\.json/.test(c.url)));
    assert.ok(!app.calls.some(c => /season-games\.json/.test(c.url)), param + ': bio alone needs only the small players file');
    if (label) assert.match(app.$('#seasonStatus').textContent, label, param);
  }
  // a player with no bio drops out while a bio filter is on, and is back when it is off
  const guard = S.players.find(p => BIO.players[p[0]]?.[0] === 'G'), thin = { ...BIO, players: { ...BIO.players } };
  delete thin.players[guard[0]];
  const route = { ...routes(), 'data:season-bio.json': thin };
  const off = await boot({ hash: '#v=season&all=1', routes: route });
  await ready(off);
  assert.ok(names(off).includes(guard[1]));
  const on = await boot({ hash: '#v=season&all=1&pos=G', routes: route });
  await ready(on);
  assert.ok(!names(on).includes(guard[1]));
});

test('player games and team games honour the filters too (from the full rows)', async () => {
  const pg = await boot({ hash: '#v=season&s=pg&pos=C&rl=b&vn=h', routes: routes() });
  const want = rows.filter(o => BIO.players[pid(o)]?.[0] === 'C' && o.gs === 0 && o.home === 1);
  await pg.settle(() => pg.$$('#seasonTable tbody tr').length === want.length);
  assert.deepEqual(names(pg).sort(), want.map(pname).sort());
  for (const tr of pg.$$('#seasonTable tbody tr')) assert.match(cell(pg, tr, 'Game'), / vs /, 'home games read "vs"');
  assert.match(pg.$('#seasonStatus').textContent, /player games by GmSc · highest first · home games, bench, centers$/);

  const tg = await boot({ hash: '#v=season&s=tg&vn=a', routes: routes() });
  await tg.settle(() => tg.$$('#seasonTable tbody tr').length === S.trows.filter(r => r[3] === 0).length);
  for (const tr of tg.$$('#seasonTable tbody tr')) assert.match(cell(tg, tr, 'Opp'), /^@ /);
  assert.ok(!tg.$('[data-f=role]').closest('#seasonFilters').querySelector('[data-f=role]:not([hidden])'), 'player-only filters are hidden on the team tab');
  assert.equal(tg.$('[data-f=venue]').hidden, false);
});

test('filters live in the URL, ignore unknown values, and can be changed from the Filters panel', async () => {
  const app = await boot({ hash: '#v=season&s=pg&rl=s&mn=20&pos=F&pos2=x&ht=nonsense', routes: routes() });
  await ready(app);
  const val = k => app.$('[data-f=' + k + ']').value;
  assert.deepEqual(['role', 'mins', 'pos', 'ht'].map(val), ['s', '20', 'F', '']);
  assert.equal(app.$('#seasonN').textContent, ' (3)');
  const set = (k, v) => { const sel = app.$('[data-f=' + k + ']'); sel.value = v; sel.dispatchEvent(new app.window.Event('change')); };
  set('role', '');
  set('exp', '0');
  await app.settle(() => /rookies$/.test(app.$('#seasonStatus').textContent));
  const q = new URLSearchParams(app.window.location.hash.slice(1));
  assert.deepEqual([q.get('rl'), q.get('mn'), q.get('pos'), q.get('exp'), q.get('s')], [null, '20', 'F', '0', 'pg']);
  // the avg tab (no per-game rows for these) keeps what applies to it; the team tab drops the player filters from the URL
  app.$('#seasonTabs [data-s=tg]').click();
  await app.settle(() => app.window.location.hash.includes('s=tg'));
  const t = new URLSearchParams(app.window.location.hash.slice(1));
  assert.deepEqual([t.get('mn'), t.get('pos'), t.get('exp')], [null, null, null]);
});
