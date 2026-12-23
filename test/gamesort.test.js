// Sorting the day's games: favourites first by default, or everything by tip-off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture } from './harness.js';

// scoreboard fixture, by tip-off: DET@ATL 20:30Z, OKC@MIA 23:00Z, ORL@WSH / DEN@CHI / DAL@UTAH 00:00Z (scoreboard order), IND@NY 01:00Z, BOS@GS 01:30Z
const order = app => Array.from(app.$$('#homeGames .gc'), c => Array.from(c.querySelectorAll('tbody tr .ab'), x => x.textContent.replace('@', '').slice(0, 4)).join('-'));
const storage = { 'nbapbp.settings': { v: 2, follow: ['MIA', 'BOS'] } };
const BY_TIME = ['DET-ATL', 'OKC-MIA', 'ORL-WSH', 'DEN-CHI', 'DAL-UTAH', 'IND-NY', 'BOS-GS'];

test('games get a start time from the scoreboard', async () => {
  const app = await boot({ hash: '', storage });
  await app.settle(() => app.$$('#homeGames .gc').length === 7);
  const starts = [...app.eval('state.games')].map(g => g.start);
  assert.deepEqual(starts, fixture('scoreboard').events.map(e => Date.parse(e.date)));
});

test('favourite teams first by default, then everything else by start time', async () => {
  const app = await boot({ hash: '', storage });
  await app.settle(() => app.$$('#homeGames .gc').length === 7);
  assert.deepEqual(order(app), ['OKC-MIA', 'BOS-GS', 'DET-ATL', 'ORL-WSH', 'DEN-CHI', 'DAL-UTAH', 'IND-NY']);
  const [fav, time] = app.$$('#gsortHome button');
  assert.deepEqual([fav.textContent, fav.getAttribute('aria-pressed'), time.getAttribute('aria-pressed')], ['Favorites first', 'true', 'false']);
});

test('Start time sorts every game by tip-off, is remembered, and Favorites first brings the default back', async () => {
  const app = await boot({ hash: '', storage });
  await app.settle(() => app.$$('#homeGames .gc').length === 7);
  app.$$('#gsortHome button')[1].click();
  assert.deepEqual(order(app), BY_TIME);
  assert.equal(app.$$('#gsortHome button')[1].getAttribute('aria-pressed'), 'true');
  assert.equal(JSON.parse(app.window.localStorage.getItem('nbapbp.settings')).gameSort, 'time');
  // next visit
  const again = await boot({ hash: '', storage: { 'nbapbp.settings': { v: 2, follow: ['MIA', 'BOS'], gameSort: 'time' } } });
  await again.settle(() => again.$$('#homeGames .gc').length === 7);
  assert.deepEqual(order(again), BY_TIME);
  again.$$('#gsortHome button')[0].click();
  assert.equal(order(again)[0], 'OKC-MIA');
  assert.equal(JSON.parse(again.window.localStorage.getItem('nbapbp.settings')).gameSort, undefined, 'the default is not stored');
});

test('the games grid and the strip inside a game follow the same order', async () => {
  const grid = await boot({ hash: '#v=game', storage: { 'nbapbp.settings': { v: 2, follow: ['MIA', 'BOS'] } } });
  await grid.settle(() => grid.$$('#gameList .gc').length === 7);
  grid.$$('#gsortList button')[1].click();
  assert.deepEqual(Array.from(grid.$$('#gameList .gc'), c => Array.from(c.querySelectorAll('tbody tr .ab'), x => x.textContent.replace('@', '').slice(0, 4)).join('-')), BY_TIME);
  const game = await boot({ hash: '#g=401910030', storage: { 'nbapbp.settings': { v: 2, follow: ['MIA', 'BOS'], gameSort: 'time' } } });
  await game.settle(() => game.$$('#games button').length === 7);
  assert.match(game.$$('#games button')[0].textContent, /DET/);
  assert.match(game.$$('#games button')[6].textContent, /BOS/);
});
