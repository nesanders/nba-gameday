// Triple-doubles on the daily leaders: a TD badge on leaderboard rows, game cards and the box score, and a "Triple-double" strip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';

// Bam Adebayo (MIA) in the live game: 17 pts, 9 reb, 7 ast -> make it 17 / 10 / 10
const LIVE = '401910030';
const tdSummary = () => {
  const s = JSON.parse(JSON.stringify(fixture('summary-' + LIVE)));
  const t = s.boxscore.players.find(x => x.team.abbreviation === 'MIA').statistics[0];
  const L = t.labels, a = t.athletes.find(x => x.athlete.shortName === 'B. Adebayo');
  a.stats[L.indexOf('REB')] = '10'; a.stats[L.indexOf('AST')] = '10';
  return s;
};
const routes = () => ({ ...defaultRoutes(), ['summary:' + LIVE]: tdSummary() });

test('leaders view: the triple-double strip names the player and the three categories; the leaderboard row carries a TD badge', async () => {
  const app = await boot({ hash: '#v=leaders', routes: routes() });
  await app.settle(() => app.$$('#leaders .card li').length > 0);
  const strip = app.$('#leaders .tdstrip');
  assert.ok(strip, 'strip');
  assert.match(strip.textContent, /Triple-double/);
  assert.match(strip.textContent, /Bam Adebayo/);
  assert.match(strip.textContent, /MIA · 17 pts · 10 reb · 10 ast · live/);
  assert.equal(strip.querySelectorAll('.it').length, 1, 'only one triple-double in these games');
  const badges = app.$$('#leaders .card .tdb');
  assert.ok(badges.length >= 1);
  assert.ok(badges.every(b => b.closest('li').textContent.includes('Adebayo')));
  assert.match(badges[0].title, /Triple-double: 17 pts, 10 reb, 10 ast/);
});

test('home shows the strip above the performers and a badge on the game card; the box score row has the badge too', async () => {
  const home = await boot({ hash: '', routes: routes() });
  await home.settle(() => home.$$('#homeLeaders .card').length > 0);
  assert.ok(home.$('#homeLeaders .tdstrip'));
  assert.equal(home.$('#homeLeaders').firstElementChild.classList.contains('tdstrip'), true);
  await home.settle(() => home.$$('#homeGames .gc .tdb').length > 0);
  assert.ok([...home.$$('#homeGames .gc .tdb')].every(b => b.parentElement.textContent.includes('Adebayo')));
  const game = await boot({ hash: '#g=' + LIVE, routes: routes() });
  await game.settle(() => game.$$('table.bx tbody tr').length > 0);
  const rows = [...game.$$('table.bx tbody tr')].filter(tr => tr.querySelector('.tdb'));
  assert.equal(rows.length, 1);
  assert.match(rows[0].textContent, /Adebayo/);
});

test('no triple-double, no strip and no badges (the untouched fixtures have none in these games)', async () => {
  const app = await boot({ hash: '#v=leaders' });
  await app.settle(() => app.$$('#leaders .card li').length > 0);
  assert.equal(app.$('#leaders .tdstrip'), null);
  assert.equal(app.$$('.tdb').length, 0);
  assert.equal(app.eval('isTD({ pts: 35, reb: 15, ast: 10, stl: 0, blk: 0 })'), true);
  assert.equal(app.eval('isTD({ pts: 35, reb: 15, ast: 9, stl: 0, blk: 0 })'), false);
  assert.equal(app.eval('isTD({ pts: 12, reb: 10, ast: 3, stl: 10, blk: 0 })'), true, 'steals count');
});
