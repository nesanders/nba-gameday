// Standings page: one small request when opened, conference tables in seed order, division view as a second request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';

const CONF = fixture('standings'), DIV = fixture('standings-div');
const stat = (e, n) => e.stats.find(s => s.name === n);
const rowsOf = app => app.$$('#standTable tbody tr');
const standCalls = app => app.calls.filter(c => c.key.startsWith('standings'));

test('opening Standings loads one request and shows both conferences in seed order', async () => {
  const app = await boot({ hash: '#v=standings' });
  await app.settle(() => rowsOf(app).length === 30);
  assert.deepEqual(standCalls(app).map(c => c.key), ['standings']);
  assert.equal(app.$$('#standTable h2').length, 2);
  assert.match(app.$('#standStatus').textContent, /^2026-27 regular season · updated /);
  CONF.children.forEach((c, ci) => {
    const want = [...c.standings.entries].sort((a, b) => stat(a, 'playoffSeed').value - stat(b, 'playoffSeed').value);
    const tbl = app.$$('#standTable table')[ci];
    const got = Array.from(tbl.querySelectorAll('tbody tr'), tr => [tr.querySelector('.rk').textContent, tr.querySelector('td b').textContent, tr.children[1].textContent]);
    assert.deepEqual(got, want.map(e => [String(stat(e, 'playoffSeed').value), e.team.abbreviation, stat(e, 'overall').displayValue]));
  });
  assert.equal(app.$('#navStand').getAttribute('aria-pressed'), 'true');
  assert.equal(app.$('#games').hidden, true, 'no game strip');
  assert.equal(app.$('#day').hidden, true, 'no date picker');
});

test('lines after the 6th and 10th seeds; followed teams are highlighted', async () => {
  const app = await boot({ hash: '#v=standings' });
  await app.settle(() => rowsOf(app).length === 30);
  for (const tbl of app.$$('#standTable table')) {
    const rows = Array.from(tbl.querySelectorAll('tbody tr'));
    assert.deepEqual(rows.map((r, i) => [i + 1, r.classList.contains('cut6'), r.classList.contains('cut10')]).filter(([, a, b]) => a || b), [[6, true, false], [10, false, true]]);
  }
  const fol = rowsOf(app).filter(r => r.classList.contains('fol')).map(r => r.querySelector('td b').textContent).sort();
  assert.deepEqual(fol, ['LAL', 'PHI', 'SA']);
});

test('division view is a second, separate request; W-L is built from wins and losses; switching back does not refetch', async () => {
  const app = await boot({ hash: '#v=standings' });
  await app.settle(() => rowsOf(app).length === 30);
  app.$('#standMode button[data-m=div]').click();
  await app.settle(() => app.$$('#standTable h2').length === 6);
  assert.deepEqual(standCalls(app).map(c => c.key), ['standings', 'standings:3']);
  assert.match(app.window.location.hash, /sm=div/);
  const atl = DIV.children[0].children.find(g => g.name === 'Atlantic').standings.entries;
  const tbl = app.$$('#standTable table')[0];
  const first = tbl.querySelector('tbody tr');
  const best = [...atl].sort((a, b) => stat(b, 'wins').value - stat(a, 'wins').value)[0];
  assert.equal(first.querySelector('td b').textContent, best.team.abbreviation);
  assert.equal(first.children[1].textContent, stat(best, 'wins').displayValue + '-' + stat(best, 'losses').displayValue);
  assert.equal(tbl.querySelectorAll('tr.cut6').length, 0, 'seed lines only apply to conference tables');
  app.$('#standMode button[data-m=conf]').click();
  await app.settle(() => app.$$('#standTable h2').length === 2);
  assert.equal(standCalls(app).length, 2);
  assert.doesNotMatch(app.window.location.hash, /sm=/);
});

test('the Standings button is a navigation (Back returns), and a shared link opens the division view', async () => {
  const app = await boot({ hash: '' });
  await app.settle(() => app.$$('#homeGames .gc').length > 0);
  app.$('#navStand').click();
  await app.settle(() => rowsOf(app).length === 30);
  assert.equal(app.window.location.hash, '#v=standings');
  app.window.history.back();
  await app.settle(() => app.$('#standView').hidden && !app.$('#homeView').hidden);
  const d = await boot({ hash: '#v=standings&sm=div' });
  await d.settle(() => d.$$('#standTable h2').length === 6);
  assert.equal(d.$('#standMode button[aria-pressed=true]').dataset.m, 'div');
  assert.deepEqual(standCalls(d).map(c => c.key), ['standings:3']);
});

test('a failed request says so instead of leaving an empty page', async () => {
  const routes = defaultRoutes(); delete routes.standings;
  const app = await boot({ hash: '#v=standings', routes });
  await app.settle(() => /aren’t available/.test(app.$('#standStatus').textContent));
  assert.equal(rowsOf(app).length, 0);
});
