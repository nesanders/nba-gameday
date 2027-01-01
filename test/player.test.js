// The player card: click a player's name for bio and season averages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';
import { emptyState, addGame, outputs, PCOLS } from '../scripts/build-season.mjs';

const GAMES = [['401910029', '2026-11-22'], ['401910030', '2026-11-22'], ['401910031', '2026-11-21'], ['401910032', '2026-11-20'], ['401910033', '2026-11-19']];
const S = emptyState(2027);
for (const [id, day] of GAMES) addGame(S, fixture('summary-' + id), day, id);
S.through = '2026-11-22';
const files = outputs(S, '2026-11-23T11:40:00Z');
const BIO = fixture('season-bio');
const routes = (extra = {}) => ({ ...defaultRoutes(), ...Object.fromEntries(Object.entries(files).map(([k, v]) => ['data:' + k, v])), 'data:season-bio.json': BIO, ...extra });
const obj = (cols, r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]));
const rows = S.rows.map(r => obj(PCOLS, r));

// the final game's box: first player of the first team, and what the season rows say about them
const box = fixture('summary-401910029').boxscore.players[0];
const ath = box.statistics[0].athletes.find(a => a.stats.length && a.stats[0] !== '0').athlete;
const mine = rows.filter(o => S.players[o.p][0] === ath.id);
const perGame = k => (mine.reduce((a, o) => a + o[k], 0) / mine.length).toFixed(1);
const open = async (app) => {
  const link = [...app.$$('table.bx tbody a')].find(a => a.textContent === ath.shortName);
  assert.ok(link, 'the box lists ' + ath.shortName);
  link.click();
  await app.settle(() => /Basketball Reference/.test(app.$('#pBody').textContent));
};
const tile = (app, label) => [...app.$$('#pBody .pt3 > div, #pBody .pst > div')].find(d => d.querySelector('span').textContent === label);

test('clicking a name in the box score opens a card with bio and season averages', async () => {
  const app = await boot({ hash: '#g=401910029', routes: routes() });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  assert.equal(app.$('#player').hidden, true);
  await open(app);
  assert.equal(app.$('#player').hidden, false);
  assert.equal(app.$('#pName').textContent, ath.displayName);
  const bio = BIO.players[ath.id], text = app.$('.pbio').textContent;
  assert.ok(text.includes(box.team.abbreviation), 'team');
  assert.ok(text.includes(bio[0]) && text.includes(Math.floor(bio[1] / 12) + '\u2019' + (bio[1] % 12) + '\u201d') && text.includes(bio[2] + ' lb'), text);
  assert.match(text, bio[4] === 0 ? /rookie/ : new RegExp(bio[4] + ' years?'));
  for (const [label, k] of [['PTS', 'pts'], ['AST', 'ast'], ['STL', 'stl'], ['MIN', 'min']]) assert.equal(tile(app, label).querySelector('b').textContent, perGame(k), label);
  assert.equal(tile(app, 'GP').querySelector('b').textContent, String(mine.length));
  assert.match(app.$('.pfoot').textContent, /Per game · through Nov 22/);
  assert.match(app.$('.pfoot a').href, /basketball-reference\.com/);
  assert.match(app.window.location.hash, new RegExp('p=' + ath.id));
  assert.match(app.window.location.hash, /g=401910029/, 'the game underneath stays in the URL');
});

test('ranks among qualified players use the same numbers as the Per game table', async () => {
  const app = await boot({ hash: '#g=401910029', routes: routes() });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  await open(app);
  const total = new Map(); rows.forEach(o => total.set(o.p, (total.get(o.p) || 0) + 1));
  const games = S.teams.map((_, t) => S.trows.filter(r => r[1] === t).length);
  const per = new Map();
  for (const o of rows) { const a = per.get(o.p) || { pts: 0, gp: 0, t: o.t }; a.pts += o.pts; a.gp++; a.t = o.t; per.set(o.p, a); }
  const qual = [...per.entries()].filter(([, a]) => a.gp >= 0.7 * games[a.t]);
  const me = per.get(S.players.findIndex(p => p[0] === ath.id));
  const rank = 1 + qual.filter(([, a]) => a.pts / a.gp > me.pts / me.gp).length;
  const shown = tile(app, 'PTS').querySelector('i');
  if (me.gp >= 0.7 * games[me.t]) assert.equal(shown.textContent, '#' + rank); else assert.equal(shown, null);
});

test('close with the button, Escape, the backdrop or Back; the URL follows', async () => {
  const app = await boot({ hash: '#g=401910029', routes: routes() });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  const base = app.window.location.hash;
  const closed = () => app.$('#player').hidden && app.window.location.hash === base;
  await open(app); app.$('#pClose').click();
  await app.settle(closed);
  await open(app); app.window.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape' }));
  await app.settle(closed);
  await open(app); app.$('#player').click();
  await app.settle(closed);
  await open(app); app.window.history.back();
  await app.settle(closed);
  assert.equal(app.$('#gameView').hidden, false, 'Back only closed the card');
});

test('a card opens from the URL on load', async () => {
  const app = await boot({ hash: '#g=401910029&p=' + ath.id, routes: routes() });
  await app.settle(() => /Basketball Reference/.test(app.$('#pBody').textContent));
  assert.equal(app.$('#player').hidden, false);
  assert.equal(app.$('#pName').textContent, ath.displayName);
});

test('names open the card in leaderboards and Season tables too; leaderboard rows keep opening the game', async () => {
  const lead = await boot({ hash: '#v=leaders', routes: routes() });
  await lead.settle(() => lead.$$('#leaders li.go a').length > 0);
  const a = lead.$('#leaders li.go a');
  a.click();
  await lead.settle(() => /Basketball Reference/.test(lead.$('#pBody').textContent));
  assert.equal(lead.$('#pName').textContent, a.textContent);
  assert.equal(lead.$('#leadersView').hidden, false, 'the name did not open the game');
  const season = await boot({ hash: '#v=season&all=1', routes: routes() });
  await season.settle(() => season.$$('#seasonTable tbody a').length > 0);
  const n = season.$('#seasonTable tbody a');
  n.click();
  await season.settle(() => /Basketball Reference/.test(season.$('#pBody').textContent));
  assert.equal(season.$('#pName').textContent, n.textContent);
  assert.ok(season.$$('#pBody .pst > div').length >= 10);
});

test('a modified click still follows the link; no season data or no bio degrades gracefully', async () => {
  const app = await boot({ hash: '#g=401910029', routes: routes({ 'data:season-players.json': null, 'data:season-bio.json': null }) });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  const link = [...app.$$('table.bx tbody a')].find(a => a.textContent === ath.shortName);
  link.dispatchEvent(new app.window.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
  assert.equal(app.$('#player').hidden, true, 'ctrl-click is left to the browser');
  link.click();
  await app.settle(() => /aren’t available/.test(app.$('#pBody').textContent));
  assert.equal(app.$('#pName').textContent, ath.displayName);
  assert.match(app.$('.pfoot a').href, /basketball-reference\.com/);
});

// ---------------------------------------------------------------- percentiles and advanced stats on the card
const midrank = (vals, x) => (100 * (vals.filter(v => v < x).length + vals.filter(v => v <= x).length)) / (2 * vals.length);
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]);
const cellOf = (app, label, nth = 0) => [...app.$$('#pBody .pt3 > div, #pBody .pst > div')].filter(d => d.querySelector('span').textContent === label)[nth];

test('the card shows percentiles next to the averages, plus per-36 and advanced sections', async () => {
  const app = await boot({ hash: '#g=401910029', routes: routes() });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  await open(app);
  assert.deepEqual([...app.$$('#pBody .psec')].map(h => h.textContent), ['Per game', 'Per 36 minutes', 'Advanced']);
  const me = rows.filter(o => S.players[o.p][0] === ath.id);                   // one game each in the fixture data
  const pts = rows.map(o => o.pts), mypts = me[0].pts;
  assert.equal(cellOf(app, 'PTS').querySelector('u').textContent, ord(Math.round(midrank(pts, mypts))));
  assert.match(cellOf(app, 'PTS').querySelector('i.pbar').getAttribute('style'), /--p:\s*\d+%/);
  assert.equal(cellOf(app, 'PTS').querySelector('i:not(.pbar)').textContent.startsWith('#'), true, 'league rank stays');
  // inverted: fewest turnovers is the high percentile
  const tov = rows.map(o => o.tov);
  assert.equal(cellOf(app, 'TO').querySelector('u').textContent, ord(Math.round(100 - midrank(tov, me[0].tov))));
  // advanced: TS% as a percentile of everyone with shots
  const ts = o => (o.fga + o.fta ? (100 * o.pts) / (2 * (o.fga + 0.44 * o.fta)) : null);
  const tsVals = rows.map(ts).filter(v => v != null);
  if (ts(me[0]) != null) {
    assert.equal(cellOf(app, 'TS%').querySelector('b').textContent, ts(me[0]).toFixed(1));
    assert.equal(cellOf(app, 'TS%').querySelector('u').textContent, ord(Math.round(midrank(tsVals, ts(me[0])))));
  }
  assert.ok(cellOf(app, 'AST/TO'), 'advanced section has AST/TO');
  assert.match(app.$('.pnote').textContent, new RegExp('vs\\. ' + rows.length + ' qualified players'));
  assert.equal(cellOf(app, 'GP').querySelector('u'), null, 'games played has no percentile');
  assert.match(cellOf(app, 'TS%').title, /percentile among qualified players/);
});

test('a player who has not played 70% of the team’s games gets values but no rank or percentiles', async () => {
  const players = JSON.parse(JSON.stringify(files['season-players.json']));
  players.teamGames = players.teamGames.map(() => 50);
  const app = await boot({ hash: '#g=401910029', routes: routes({ 'data:season-players.json': players }) });
  await app.settle(() => app.$$('table.bx tbody a').length > 0);
  await open(app);
  assert.equal(app.$$('#pBody u').length, 0);
  assert.equal(app.$$('#pBody i.pbar').length, 0);
  assert.equal(tile(app, 'PTS').querySelector('i'), null);
  assert.match(app.$('.pnote').textContent, /once a player has played 70%/);
  assert.ok(cellOf(app, 'TS%').querySelector('b').textContent.length > 0, 'still shows the value');
});
