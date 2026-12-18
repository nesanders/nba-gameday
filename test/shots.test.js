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

// Ground truth for the coordinate system: every 2 vs 3 attempt must fall on the right side of the real three-point line
// (23.75 ft arc, 22 ft corners) drawn around the basket at (25, 0). With the hoop at 5.25 instead, 37 of 178 would be wrong.
test('coordinates are measured from the basket: the real arc separates every two from every three', () => {
  const is3 = (c, y0) => { const dx = Math.abs(c.x - 25); return c.y - y0 <= Math.sqrt(23.75 ** 2 - 22 ** 2) ? dx >= 22 : Math.hypot(dx, c.y - y0) >= 23.75; };
  const shots = LOCATED.filter(p => p.pointsAttempted === 2 || p.pointsAttempted === 3);
  assert.equal(shots.filter(p => is3(p.coordinate, 0) !== (p.pointsAttempted === 3)).length, 0);
  assert.ok(shots.filter(p => is3(p.coordinate, 5.25) !== (p.pointsAttempted === 3)).length > 20, 'the old assumption fails');
});

test('full court (default): away shoots at the left basket, home at the right; half court overlays both on one basket', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const awayId = app.eval('state.away.id'), homeId = app.eval('state.home.id');
  const cx = g => +g.querySelector('.sh-ring').getAttribute('cx');
  const ids = new Map(FULL.plays.map(p => [p.id, p.team?.id]));
  const dots = app.$$('#shots .sh-shot').map(g => [ids.get(g.dataset.id), cx(g)]);
  const near = (id, f) => dots.filter(([t]) => t === id).map(([, x]) => x).filter(f).length;
  const mine = id => dots.filter(([t]) => t === id).length;
  assert.ok(near(awayId, x => x < 47) / mine(awayId) > 0.9, 'away shots sit on the left half');
  assert.ok(near(homeId, x => x > 47) / mine(homeId) > 0.9, 'home shots sit on the right half');
  assert.equal(app.$('#shots svg').getAttribute('viewBox'), '-1.5 -1.5 97 53');
  Array.from(app.$$('#shots .seg button')).find(b => b.textContent === 'Half court').click();
  await app.settle(() => app.$('#shots svg').getAttribute('viewBox') === '-1.5 -1.5 53 50');
  assert.match(app.window.location.hash, /sv=half/);
  assert.ok(app.$$('#shots .sh-shot').every(g => cx(g) >= -1 && cx(g) <= 51), 'all on one half court');
});

test('filters: quarter, shot type, result and player narrow the shots; zones and FG summary follow; all are in the URL', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  const count = () => app.$$('#shots .sh-shot').length;
  const pick = async (label, value, n) => {
    const sel = app.$('#shots select[aria-label="' + label + '"]');
    sel.value = value; sel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    await app.settle(() => count() === n);
  };
  await pick('Quarter', '2', LOCATED.filter(p => p.period.number === 2).length);
  assert.match(app.window.location.hash, /sq=2/);
  await pick('Quarter', 'all', LOCATED.length);
  await pick('Result', 'made', LOCATED.filter(p => p.scoringPlay).length);
  await pick('Result', 'missed', LOCATED.filter(p => !p.scoringPlay).length);
  await pick('Result', 'all', LOCATED.length);
  await pick('Shot type', 'dunk', LOCATED.filter(p => /dunk/i.test(p.type.text)).length);
  assert.match(app.window.location.hash, /sk=dunk/);
  await pick('Shot type', 'layup', LOCATED.filter(p => !/dunk/i.test(p.type.text) && /layup|finger roll/i.test(p.type.text)).length);
  await pick('Shot type', 'all', LOCATED.length);
  const opts = Array.from(app.$('#shots select[aria-label="Player"]').options);
  assert.ok(opts.length > 10, 'every shooter is listed');
  const top = opts[1], name = top.value, mineN = +top.textContent.match(/(\d+)$/)[1];
  await pick('Player', name, mineN);
  assert.match(app.window.location.hash, /sp=/);
  assert.equal(app.$$('#shots .sh-sum span:not(.sh-key)').length, 2);
  const again = await boot({ hash: '#g=' + G + '&t=shots&sp=' + encodeURIComponent(name) + '&sr=made&sq=1', routes: routes() });
  await again.settle(() => again.$$('#shots .sh-shot').length >= 0 && again.$$('#shots select').length === 4);
  assert.equal(again.$('#shots select[aria-label="Player"]').value, name);
  assert.equal(again.$('#shots select[aria-label="Result"]').value, 'made');
  assert.equal(again.$('#shots select[aria-label="Quarter"]').value, '1');
});

test('the zone line splits every two-pointer into rim / paint / mid and agrees with the FG total', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes() });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  for (const line of app.$$('#shots .sh-sum span:not(.sh-key)')) {
    const [fg3] = [line.firstChild.nextSibling.textContent];
    const fg = fg3.match(/FG (\d+)\/(\d+) · 3P (\d+)\/(\d+)/), z = [...line.querySelector('small').textContent.matchAll(/(\d+)\/(\d+)/g)].map(m => [+m[1], +m[2]]);
    assert.equal(z.length, 3);
    assert.equal(z.reduce((a, [, n]) => a + n, 0), +fg[2] - +fg[4], 'two-point attempts = rim + paint + mid');
    assert.equal(z.reduce((a, [m]) => a + m, 0), +fg[1] - +fg[3]);
  }
});

test('filters with nothing to show say so; an unknown player is kept in the list', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots&sp=Nobody%20Here', routes: routes() });
  await app.settle(() => app.$$('#shots select').length === 4);
  assert.equal(app.$$('#shots .sh-shot').length, 0);
  assert.match(app.$('#shots .fl-readout').textContent, /No shots match/);
  assert.equal(app.$('#shots select[aria-label="Player"]').value, 'Nobody Here');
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

test('on a phone-sized screen the court starts as a half court; choosing full court is what the URL records', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots', routes: routes(), narrow: true });
  await app.settle(() => app.$$('#shots .sh-shot').length === LOCATED.length);
  assert.equal(app.$('#shots svg').getAttribute('viewBox'), '-1.5 -1.5 53 50');
  assert.doesNotMatch(app.window.location.hash, /sv=/);
  Array.from(app.$$('#shots .seg button')).find(b => b.textContent === 'Full court').click();
  await app.settle(() => app.$('#shots svg').getAttribute('viewBox') === '-1.5 -1.5 97 53');
  assert.match(app.window.location.hash, /sv=full/);
  const wide = await boot({ hash: '#g=' + G + '&t=shots&sv=half', routes: routes() });
  await wide.settle(() => wide.$$('#shots .sh-shot').length === LOCATED.length);
  assert.equal(wide.$('#shots svg').getAttribute('viewBox'), '-1.5 -1.5 53 50');
});
