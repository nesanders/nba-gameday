// Team emblems: original inline-SVG badges for every team, shown across the UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './harness.js';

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
