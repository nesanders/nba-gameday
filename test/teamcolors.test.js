// Team colours: a matchup of look-alike colours (OKC blue vs MIN blue) must still be told apart everywhere on the game screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './harness.js';

const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(...hex(a).map((v, i) => v - hex(b)[i]));

test('look-alike team colours: the home team switches to its alternate colour, or a fixed one', async () => {
  const app = await boot({ hash: '#g=401910030' });
  await app.settle(() => app.$$('#box .th').length === 2);
  const pairs = [
    [{ color: '#007ac1', alt: '#ef3b24' }, { color: '#236192', alt: '#78be20' }, '#78be20'],   // OKC away, MIN home: green alternate
    [{ color: '#007ac1', alt: '#ef3b24' }, { color: '#1d428a', alt: '#ffc72c' }, null],        // another blue
    [{ color: '#007ac1', alt: '#ef3b24' }, { color: '#0c2340', alt: '#236192' }, null],        // OKC vs Minnesota's navy: still both blue
    [{ color: '#860038', alt: null }, { color: '#007ac1', alt: null }, null],                  // already different: home keeps its own
  ];
  for (const [a, h, alt] of pairs) {
    const c = app.eval(`teamColors(${JSON.stringify(a)}, ${JSON.stringify(h)})`);
    assert.ok(dist(c.a, c.h) > 100, JSON.stringify([a, h, c]));
    if (alt) assert.equal(c.h, alt);
  }
  const c = app.eval(`teamColors({color:'#860038'}, {color:'#007ac1'})`);
  assert.equal(c.h, '#007ac1');
});

test('the game screen uses one colour per team in the score header, box score, plays and tinted backgrounds', async () => {
  const app = await boot({ hash: '#g=401910030&t=box' });
  await app.settle(() => app.$$('#box .th').length === 2);
  const c = app.eval('teamColors(state.away, state.home)');
  const ab = sel => Array.from(app.$$(sel), e => e.style.getPropertyValue('--c'));
  assert.deepEqual(ab('#score .ab'), [c.a, c.h]);
  assert.deepEqual(ab('#box .th'), [c.a, c.h], 'header band');
  assert.deepEqual(ab('#box .tw'), [c.a, c.h], 'table background');
  await app.settle(() => app.$$('#playsPane .p').length > 0);
  const tags = new Set(ab('#playsPane .p .tm').filter(Boolean));
  assert.ok([...tags].every(t => t === c.a || t === c.h));
  assert.match(app.eval(`document.head.textContent`), /\.tw\{--tint:color-mix/);
});
