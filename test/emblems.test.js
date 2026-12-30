// Team emblems: original inline-SVG badges for every team, shown across the UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, defaultRoutes } from './harness.js';

const G = '401910117';
const routes = () => ({ ...defaultRoutes(), ['summary:' + G]: 'summary-' + G });

test('every team has an emblem: glyph, colours and no external references', async () => {
  const app = await boot({ hash: '' });
  await app.settle(() => app.$$('#homeGames .gc').length > 0);
  const teams = app.eval('TEAMS');
  assert.equal(teams.length, 30);
  assert.deepEqual([...teams].sort(), Object.keys(app.eval('EMB')).sort(), 'one glyph per team');
  assert.deepEqual([...teams].sort(), Object.keys(app.eval('EMB_COLORS')).sort(), 'one colour pair per team');
  for (const abbr of teams) {
    const e = app.eval(`emblem({ abbr: '${abbr}' }, 40)`);
    assert.equal(e.tagName.toLowerCase(), 'svg', abbr);
    const svg = e.outerHTML;
    assert.ok(svg.length > 300 && svg.length < 1100, abbr + ' ' + svg.length + ' bytes');
    assert.doesNotMatch(svg, /href|<image|url\(|<script|on\w+=/i, abbr);
    assert.equal(e.getAttribute('height'), '40');
  }
});

test('emblem input is validated: bad colours and odd abbreviations never reach the markup', async () => {
  const app = await boot({ hash: '' });
  await app.settle(() => app.$$('#homeGames .gc').length > 0);
  const e = app.eval(`emblem({ abbr: 'OKC', color: '"><script>x</script>', alt: 'red' }, 20)`).outerHTML;
  assert.doesNotMatch(e, /script/);
  assert.match(e, /#007ac1/, 'falls back to the built-in colour');
  assert.equal(app.eval(`emblem({ abbr: 'ZZZ' }, 20)`).nodeType, 3, 'unknown team without colours: nothing drawn');
  assert.doesNotMatch(app.eval(`emblem({ abbr: '<b>', color: '#112233' }, 20, true)`).outerHTML, /<b>/);
});

test('emblems appear on the score header, strip, box headings, quarter tables, cards and standings', async () => {
  const app = await boot();
  await app.settle(() => app.$$('table.bx').length === 2);
  assert.equal(app.$$('#score svg.emb').length, 2);
  assert.ok(app.$$('#games svg.emb').length >= 2);
  assert.equal(app.$$('.th svg.emb').length, 2);
  const home = await boot({ hash: '' });
  await home.settle(() => home.$$('#homeGames .gc').length > 0);
  assert.ok(home.$$('#homeGames .gc svg.emb').length >= 2);
  const st = await boot({ hash: '#v=standings' });
  await st.settle(() => st.$$('#standView table.st tbody tr').length >= 15);
  assert.ok(st.$$('#standView table.st svg.emb').length >= 15);
});

test('badge style is a setting: ring (circle with the abbreviation), none, and the choice is saved as a difference', async () => {
  const ring = await boot({ storage: { 'nbapbp.settings': { v: 2, badge: 'ring' } } });
  await ring.settle(() => ring.$$('table.bx').length === 2);
  const r = ring.$('#score svg.emb');
  assert.ok(r.querySelector('circle') && !r.querySelector('path[d^="M4 4h40"]'), 'ring, not shield');
  assert.equal(r.getAttribute('width'), r.getAttribute('height'));
  assert.match(r.textContent, /^(OKC|MIA)$/);
  const none = await boot({ storage: { 'nbapbp.settings': { v: 2, badge: 'none' } } });
  await none.settle(() => none.$$('table.bx').length === 2);
  assert.equal(none.$$('svg.emb').length, 0);
  const app = await boot();
  await app.settle(() => app.$$('table.bx').length === 2);
  assert.equal(app.eval('settings.badge'), 'shield');
  app.$('#gear').click();
  const sel = Array.from(app.$$('#setControls label')).find(l => l.firstChild.textContent === 'Team badges').querySelector('select');
  assert.deepEqual(Array.from(sel.options, o => o.value), ['shield', 'ring', 'none']);
  assert.equal(app.eval('JSON.stringify(settings.badge)'), '"shield"');
});

test('shot chart: emblems sit in the centre circle, never in the paint', async () => {
  const app = await boot({ hash: '#g=' + G + '&t=shots&sv=full', routes: routes() });
  await app.settle(() => app.$$('#shots g.sh-home svg.emb').length === 2);
  const xs = app.$$('#shots g.sh-home svg.emb').map(e => [+e.getAttribute('x'), +e.getAttribute('width')]);
  for (const [x, w] of xs) assert.ok(x + w > 40 && x < 54, 'inside the centre circle: ' + x);
  const half = await boot({ hash: '#g=' + G + '&t=shots&sv=half', routes: routes() });
  await half.settle(() => half.$$('#shots g.sh-home svg.emb').length === 1);
  assert.ok(Math.abs(+half.$('#shots g.sh-home svg.emb').getAttribute('x') + 2.6 - 25) < 0.5);
});
