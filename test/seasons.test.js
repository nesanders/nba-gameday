// Seasons: one folder per season, an index, a season picker; the builder's pure helpers for rollover and backfill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs, seasonLabel, updateIndex, eachDay, daysToCheck, isRegularGame, bioPlan, bioRow, BIO_REFRESH_DAYS } from '../scripts/build-season.mjs';

// ---------------------------------------------------------------- builder helpers
test('season labels and the index: newest first, newest is current, entries replaced not duplicated', () => {
  assert.equal(seasonLabel(2027), '2026-27');
  assert.equal(seasonLabel(2000), '1999-00');
  const mk = (season, n) => { const S = emptyState(season); S.through = season + '-04-10'; S.games = Array.from({ length: n }, (_, i) => [String(i)]); return S; };
  let idx = updateIndex(null, mk(2026, 1230), '2026-04-11T10:00:00Z');
  assert.deepEqual(idx, { v: 1, current: 2026, seasons: [{ year: 2026, label: '2025-26', through: '2026-04-10', games: 1230, players: 0, updated: '2026-04-11' }] });
  idx = updateIndex(idx, mk(2027, 40), '2026-11-20T10:00:00Z');
  assert.equal(idx.current, 2027);
  assert.deepEqual(idx.seasons.map(s => s.year), [2027, 2026]);
  idx = updateIndex(idx, mk(2025, 1230), '2027-01-02T10:00:00Z');                 // a backfill never changes which season is current
  assert.equal(idx.current, 2027);
  assert.deepEqual(idx.seasons.map(s => s.year), [2027, 2026, 2025]);
  idx = updateIndex(idx, mk(2027, 41), '2026-11-21T10:00:00Z');
  assert.equal(idx.seasons.length, 3);
  assert.equal(idx.seasons[0].games, 41);
});

test('days to check: the current season follows the published calendar from the last settled day; a backfill walks every day', () => {
  assert.deepEqual(eachDay('2025-10-21', '2025-10-24'), ['2025-10-21', '2025-10-22', '2025-10-23', '2025-10-24']);
  const base = { start: '2026-10-20', end: '2027-04-12', today: '2026-11-22' };
  const cal = ['2026-10-19T07:00Z', '2026-10-20T07:00Z', '2026-10-22T07:00Z', '2026-11-21T08:00Z', '2026-11-23T08:00Z', '2027-05-01T07:00Z'];
  assert.deepEqual(daysToCheck({ ...base, calendar: cal, through: null, backfill: false }), ['2026-10-20', '2026-10-22', '2026-11-21']);
  assert.deepEqual(daysToCheck({ ...base, calendar: cal, through: '2026-10-22', backfill: false }), ['2026-10-22', '2026-11-21']);
  const all = daysToCheck({ start: '2025-10-21', end: '2026-04-12', today: '2026-08-01', calendar: null, through: null, backfill: true });
  assert.equal(all[0], '2025-10-21'); assert.equal(all.at(-1), '2026-04-12'); assert.equal(all.length, 174);
  assert.deepEqual(daysToCheck({ start: '2025-10-21', end: '2026-04-12', today: '2026-08-01', through: '2026-01-01', backfill: true })[0], '2026-01-01');
});

test('regular-season games: All-Star events and the tournament championship are out, quarterfinals and ordinary games are in', () => {
  const ev = (type, abbr) => ({ season: { type }, competitions: [{ type: { abbreviation: abbr } }] });
  assert.equal(isRegularGame(ev(2, 'STD')), true);
  assert.equal(isRegularGame(ev(2, 'ALLSTAR')), false);
  assert.equal(isRegularGame(ev(2, 'CC')), false);
  assert.equal(isRegularGame(ev(3, 'STD')), false, 'playoffs');
  assert.equal(isRegularGame({ season: { type: 2 }, competitions: [{}] }), true);
  const game = (...ids) => ({ season: { type: 2 }, competitions: [{ type: { abbreviation: 'STD' }, competitors: ids.map(id => ({ team: { id: String(id) } })) }] });
  assert.equal(isRegularGame(game(3, 14)), true);
  assert.equal(isRegularGame(game(30, 1)), true);
  assert.equal(isRegularGame(game(32, 3)), false, 'an all-star style team id');
  assert.equal(isRegularGame(game(3, 'x')), false);
});

test('bios: nothing to do for a season with no players (the summer bug), no weekly refresh for a finished season, no experience for old ones', () => {
  const none = emptyState(2028);
  assert.equal(bioPlan(none, null).due, false, 'a new season with no games must not rewrite the bio file');
  const S = emptyState(2026); S.players = [['1', 'A', 'A'], ['2', 'B', 'B']];
  const prev = { season: 2026, updated: '2026-04-01', players: { 1: ['G', 75, 200, '2000-01-01', null], 2: ['F', 80, 220, '1999-01-01', null] } };
  const later = new Date(Date.parse('2026-04-01') + (BIO_REFRESH_DAYS + 3) * 864e5);
  assert.equal(bioPlan(S, prev, later, true).due, true, 'the current season refreshes weekly');
  assert.equal(bioPlan(S, prev, later, false).due, false, 'a finished season does not');
  assert.equal(bioPlan({ ...S, players: [...S.players, ['3', 'C', 'C']] }, prev, later, false).due, true, 'but fills in a player it has no bio for');
  assert.equal(bioRow({ position: { abbreviation: 'G' }, height: 75, weight: 200, dateOfBirth: '2000-01-01T00:00Z', experience: { years: 5 } }, false)[4], null);
  assert.equal(bioRow({ experience: { years: 5 } })[4], 5);
});

// ---------------------------------------------------------------- the page
const build = (season, games) => { const S = emptyState(season); for (const [id, day] of games) addGame(S, fixture('summary-' + id), day, id); S.through = games.at(-1)[1]; return { S, files: outputs(S, '2027-01-01T00:00:00Z') }; };
const cur = build(2027, [['401910029', '2026-11-22'], ['401910030', '2026-11-22'], ['401910031', '2026-11-21']]);
const old = build(2026, [['401910032', '2026-04-10'], ['401910033', '2026-04-11']]);
const INDEX = { v: 1, current: 2027, seasons: [{ year: 2027, label: '2026-27', through: cur.S.through, games: 3 }, { year: 2026, label: '2025-26', through: '2026-04-11', games: 2 }] };
const two = () => ({ ...defaultRoutes(), 'data:seasons.json': INDEX,
  ...Object.fromEntries(Object.entries(cur.files).map(([k, v]) => ['data:' + k, v])), ...Object.fromEntries(Object.entries(old.files).map(([k, v]) => ['data:2026/' + k, v])),
  'data:season-bio.json': fixture('season-bio'), 'data:2026/season-bio.json': fixture('season-bio') });
const names = app => Array.from(app.$$('#seasonTable tbody tr'), tr => tr.querySelector('a').textContent);

test('one season: no picker; several: a picker with the newest first and selected', async () => {
  const one = await boot({ hash: '#v=season&all=1', routes: two() && { ...two(), 'data:seasons.json': { ...INDEX, seasons: [INDEX.seasons[0]] } } });
  await one.settle(() => one.$$('#seasonTable tbody tr').length > 0);
  assert.equal(one.$('#seasonYear').hidden, true);
  assert.match(one.$('#seasonStatus').textContent, /^Regular season through/);
  const app = await boot({ hash: '#v=season&all=1', routes: two() });
  await app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
  assert.equal(app.$('#seasonYear').hidden, false);
  assert.deepEqual(Array.from(app.$('#seasonYear').options, o => o.textContent), ['2026-27', '2025-26']);
  assert.equal(app.$('#seasonYear').value, '2027');
  assert.match(app.$('#seasonStatus').textContent, /^2026-27 regular season through/);
  assert.ok(app.calls.some(c => c.key === 'data:season-players.json') && !app.calls.some(c => c.key.startsWith('data:2026/')), 'the older season is not downloaded until chosen');
});

test('choosing a past season loads its own folder, shows its own players, and is kept in the URL', async () => {
  const app = await boot({ hash: '#v=season&all=1', routes: two() });
  await app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
  const now = names(app);
  const sel = app.$('#seasonYear'); sel.value = '2026'; sel.dispatchEvent(new app.window.Event('change'));
  await app.settle(() => /yr=2026/.test(app.window.location.hash) && /2025-26 regular season through/.test(app.$('#seasonStatus').textContent));
  assert.ok(app.calls.some(c => c.key === 'data:2026/season-players.json'));
  const then = names(app);
  assert.notDeepEqual([...then].sort(), [...now].sort());
  const want = old.S.rows.length, shown = app.$$('#seasonTable tbody tr').length;
  assert.equal(shown, new Set(old.S.rows.map(r => r[1])).size, 'every player of that season (all players on)');
  assert.ok(want > 0);
  sel.value = '2027'; sel.dispatchEvent(new app.window.Event('change'));
  await app.settle(() => !/yr=/.test(app.window.location.hash));
  assert.deepEqual([...names(app)].sort(), [...now].sort());
  const direct = await boot({ hash: '#v=season&all=1&yr=2026', routes: two() });
  await direct.settle(() => direct.$$('#seasonTable tbody tr').length > 0);
  assert.equal(direct.$('#seasonYear').value, '2026');
  assert.deepEqual([...names(direct)].sort(), [...then].sort());
  const bogus = await boot({ hash: '#v=season&all=1&yr=1999', routes: two() });
  await bogus.settle(() => bogus.$$('#seasonTable tbody tr').length > 0);
  assert.equal(bogus.$('#seasonYear').value, '2027', 'an unknown season falls back to the newest');
});

test('past seasons: ages are as of the season\'s last game day and the experience filter and statistic go away', async () => {
  const app = await boot({ hash: '#v=season&all=1&yr=2026', routes: two() });
  await app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
  const born = '1990-06-15', asOf = Date.parse('2026-04-11');
  assert.equal(app.eval(`ageOf('${born}')`), Math.floor((asOf - Date.parse(born)) / 3.15576e10));
  const exp = [...app.$$('#seasonFilters select')].find(s => s.dataset.f === 'exp');
  assert.equal(exp.hidden, true);
  const cur1 = await boot({ hash: '#v=season&all=1', routes: two() });
  await cur1.settle(() => cur1.$$('#seasonTable tbody tr').length > 0);
  assert.equal(cur1.eval(`ageOf('${born}')`), Math.floor((Date.now() - Date.parse(born)) / 3.15576e10));
  const sc = await boot({ hash: '#v=season&s=sc&yr=2026', routes: two() });
  await sc.settle(() => sc.$$('#scPlot circle').length > 0);
  assert.ok(![...sc.$$('#scCtl select')[0].options].some(o => o.value === 'exp'), 'no experience statistic for an old season');
});

test('the player card follows the season being viewed', async () => {
  const app = await boot({ hash: '#v=season&all=1&yr=2026', routes: two() });
  await app.settle(() => app.$$('#seasonTable tbody tr').length > 0);
  app.$('#seasonTable tbody a').click();
  await app.settle(() => /Basketball Reference/.test(app.$('#pBody').textContent));
  assert.match(app.$('.pfoot').textContent, /2025-26 · Per game · through Apr 11/);
  assert.ok(app.calls.some(c => c.key === 'data:2026/season-players.json'));
});
