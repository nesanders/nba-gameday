// Shot chart: locations come with the plays (summary and core API), so the tab costs no requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';

const G = '401910117';                                            // WSH @ BOS, final; every field-goal attempt has a coordinate
const FULL = fixture('summary-' + G);
const located = p => p.shootingPlay && p.coordinate && p.coordinate.x >= 0;
const LOCATED = FULL.plays.filter(located);
const routes = (extra = {}) => ({ ...defaultRoutes(), ['summary:' + G]: 'summary-' + G, ...extra });
const opacities = app => app.$$('#shots .sh-shot').map(g => +g.getAttribute('opacity'));

test('fixture sanity: free throws carry a sentinel, field goals a real location', () => {
  assert.ok(LOCATED.length > 100);
  assert.ok(FULL.plays.some(p => p.shootingPlay && p.pointsAttempted === 1), 'free throws exist');
  assert.ok(LOCATED.every(p => p.pointsAttempted >= 2));
});

test('the Shots tab draws one marker per located attempt: filled for makes, crosses for misses', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const made = LOCATED.filter(p => p.scoringPlay).length;
  assert.equal(app.$$('#shots .sh-shot > circle[fill]:not(.sh-ring)').length, made);
  assert.equal(app.$$('#shots .sh-shot > path').length, LOCATED.length - made);
  assert.equal(app.$('#gameView').dataset.tab, 'shots');
  assert.equal(app.$('#shots svg .sh-court') !== null, true);
  const fg = app.$$('#shots .sh-sum span:not(.sh-key)').map(s => s.textContent);
  assert.equal(fg.length, 2);
  assert.match(fg[0], /FG \d+\/\d+ · 3P \d+\/\d+/);
  const [m, a] = fg.map(t => t.match(/FG (\d+)\/(\d+)/).slice(1).map(Number)).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]);
  assert.deepEqual([m, a], [made, LOCATED.length]);
});

test('the basket sits where the court lines put it: made 2s cluster around (25, 5.25)', () => {
  const twos = LOCATED.filter(p => p.pointsAttempted === 2).map(p => Math.hypot(p.coordinate.x - 25, p.coordinate.y - 5.25)).sort((a, b) => a - b);
  assert.ok(twos[twos.length >> 1] < 8, 'median two-pointer is near the rim');
  const threes = LOCATED.filter(p => p.pointsAttempted === 3).map(p => Math.hypot(p.coordinate.x - 25, p.coordinate.y - 5.25)).sort((a, b) => a - b);
  assert.ok(threes[threes.length >> 1] > 21 && threes[threes.length >> 1] < 26, 'median three-pointer is out at the arc');
});

test('older shots fade by default (newest fully opaque); the toggle turns it off and the URL remembers', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const ops = opacities(app);
  assert.equal(ops.at(-1), 1);
  assert.ok(ops.at(-2) < 1 && ops.at(-2) > 0.9, 'one shot back barely fades');
  assert.equal(ops[0], 0.12, 'the oldest sit at the floor');
  assert.ok(ops.every((o, i) => i === 0 || o >= ops[i - 1]), 'opacity never decreases toward the newest');
  assert.ok(app.$('#shots input[type=checkbox]').checked);
  assert.doesNotMatch(app.window.location.hash, /sf=/);
  app.$('#shots input[type=checkbox]').click();
  await app.settle(() => opacities(app).every(o => o === 1));
  assert.match(app.window.location.hash, /sf=0/);
  const again = await boot({ hash: '#g=' + G + '&t=shots&sf=0', routes: routes() });
  await again.settle(() => again.$$('#shots .sh-shot').length === LOCATED.length);
  assert.ok(opacities(again).every(o => o === 1));
  assert.equal(again.$('#shots input[type=checkbox]').checked, false);
});

test('team buttons filter the shots; the URL carries the team', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const abbr = app.eval('state.away.abbr'), id = app.eval('state.away.id');
  const mine = LOCATED.filter(p => p.team.id === id).length;
  Array.from(app.$$('#shots .seg button')).find(b => b.textContent === abbr).click();
  await app.settle(() => app.$$('#shots .sh-shot').length === mine);
  assert.equal(app.$$('#shots .sh-sum span:not(.sh-key)').length, 1);
  assert.match(app.window.location.hash, new RegExp('st=' + abbr));
  assert.equal(opacities(app).at(-1), 1, 'fading follows the filtered shots');
  const again = await boot({ hash: '#g=' + G + '&t=shots&st=' + abbr, routes: routes() });
  await again.settle(() => again.$$('#shots .sh-shot').length === mine);
});

test('tapping a shot shows its play text and time', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const g = app.$$('#shots .sh-shot')[3];
  g.querySelector('circle').dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
  const p = LOCATED[3];
  assert.ok(app.$('#shots .fl-readout').textContent.endsWith(p.text));
  assert.match(app.$('#shots .fl-readout').textContent, /^Q1 \d+:\d\d/);
  assert.ok(app.$('#shots .sh-shot.sel'));
});

test('live: new shots stream in over the lightweight path and pulse once; older ones do not', async () => {
  const HAVE = 300;
  const live = { ...FULL, plays: FULL.plays.slice(0, HAVE),
    header: { ...FULL.header, competitions: [{ ...FULL.header.competitions[0], status: { type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, detail: '5:00 - 3rd Quarter', shortDetail: '5:00 - 3rd' } } }] } };
  const toCore = p => ({ ...p, team: { $ref: 'http://x/teams/' + p.team?.id + '?lang=en' } });
  const core = { items: FULL.plays.slice(0, HAVE + 20).map(toCore) };
  const status = { displayClock: '3:00', period: 3, type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, detail: '3:00 - 3rd Quarter', shortDetail: '3:00 - 3rd' } };
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes({ ['summary:' + G]: live, ['core:plays:' + G]: core, ['core:status:' + G]: status }) });
  const before = FULL.plays.slice(0, HAVE).filter(located).length;
  await app.settle(() => app.$$('#shots .sh-shot').length === before);
  assert.equal(app.$$('#shots .sh-new').length, 0, 'the first draw does not pulse');
  await app.eval('loadPBP()');
  const after = FULL.plays.slice(0, HAVE + 20).filter(located).length;
  assert.ok(after > before, 'the extra plays include shots');
  await app.settle(() => app.$$('#shots .sh-shot').length === after);
  assert.equal(app.$$('#shots .sh-new').length, after - before);
  assert.equal(app.$$('#shots .sh-shot')[before - 1].querySelector('.sh-new'), null);
  assert.equal(opacities(app).at(-1), 1);
});

test('no coordinates (older fixtures) → an empty court with a note, no errors', async () => {
  const app = await boot({ hash: '#g=401910030&t=shots' });
  await app.settle(() => /Live|Final|·/.test(app.$('#status').textContent) && app.$$('#list li').length > 0);
  assert.equal(app.$$('#shots .sh-shot').length, 0);
  assert.match(app.$('#shots .fl-readout').textContent, /No shot locations/);
});

test('team abbreviation from the URL that is not in the game is ignored', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots&st=ZZZ', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
});
