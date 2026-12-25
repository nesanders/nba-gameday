// Game flow: score timeline, quarter stats, facts, charts, card sparklines and day highlights.
// Everything is derived from play-by-play the page already has; these tests check it against independent ground truth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, fixture, defaultRoutes } from './harness.js';

const REG = '401910029', OT = '401909859', CLOSE = '401910104';       // DET@ATL final · NO@DEN final in OT · BKN@DET final
const routesFor = (...ids) => ({ scoreboard: 'scoreboard', ...Object.fromEntries(ids.map(id => ['summary:' + id, 'summary-' + id])) });
const plain = x => JSON.parse(JSON.stringify(x));                // values from the page live in another realm: compare as plain data
// boot at home and let the page finish loading, so a test that only calls page functions doesn't end mid-load
async function bootReady(opts = {}) {
  const app = await boot({ hash: '', ...opts });
  await app.settle(() => /updated/.test(app.$('#homeStatus').textContent));
  return app;
}
const KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'orb', 'drb', 'ast', 'tov', 'stl', 'blk', 'pf'];

// ---- independent ground truth ------------------------------------------------------------------------------------
const secsOf = (period, clock) => {
  const left = clock.includes(':') ? +clock.split(':')[0] * 60 + parseFloat(clock.split(':')[1]) : parseFloat(clock);
  return period <= 4 ? period * 720 - left : 2880 + (period - 4) * 300 - left;
};
function truth(summary) {
  const comp = summary.header.competitions[0];
  const side = ha => comp.competitors.find(c => c.homeAway === ha);
  const aId = String(side('away').team.id), hId = String(side('home').team.id);
  const ev = [];
  let a = 0, h = 0;
  for (const p of summary.plays) {
    if (!p.scoringPlay || !p.scoreValue) continue;
    const tid = String(p.team?.id);
    if (tid === aId) a += p.scoreValue; else if (tid === hId) h += p.scoreValue; else continue;
    ev.push({ t: secsOf(p.period.number, p.clock.displayValue), a, h, q: p.period.number });
  }
  // lead changes: the leader differs from the previous leader (ties don't count); ties: margin returns to zero
  let leader = 0, changes = 0, ties = 0, prev = 0;
  for (const e of ev) {
    const m = e.a - e.h, s = Math.sign(m);
    if (s !== 0) { if (leader && s !== leader) changes++; leader = s; } else if (prev !== 0) ties++;
    prev = m;
  }
  // longest unanswered run per team
  const run = { a: 0, h: 0 };
  let pa = 0, ph = 0, ra = 0, rh = 0;
  for (const e of ev) {
    if (e.a > pa) { ra += e.a - pa; rh = 0; } else { rh += e.h - ph; ra = 0; }
    run.a = Math.max(run.a, ra); run.h = Math.max(run.h, rh);
    pa = e.a; ph = e.h;
  }
  // time in lead by walking every second
  const end = Math.max(...summary.plays.map(p => secsOf(p.period.number, p.clock.displayValue)));
  const time = { a: 0, h: 0, tied: 0 };
  let i = -1, m = 0;
  for (let s = 0; s < end; s++) {
    while (i + 1 < ev.length && ev[i + 1].t <= s) i++;
    m = i < 0 ? 0 : ev[i].a - ev[i].h;
    time[m > 0 ? 'a' : m < 0 ? 'h' : 'tied']++;
  }
  const lead = { a: Math.max(0, ...ev.map(e => e.a - e.h)), h: Math.max(0, ...ev.map(e => e.h - e.a)) };
  const lines = ha => side(ha).linescores.map(l => +l.displayValue);
  return { aId, hId, ev, changes, ties, run, time, lead, end, final: { a, h }, lines: { a: lines('away'), h: lines('home') } };
}
function boxTotals(summary, teamId) {
  const k = summary.boxscore.players.findIndex(tp => String(tp.team.id) === teamId);
  const st = summary.boxscore.players[k].statistics[0], L = st.labels, T = st.totals, at = l => T[L.indexOf(l)];
  const [fgm, fga] = at('FG').split('-').map(Number), [tpm, tpa] = at('3PT').split('-').map(Number), [ftm, fta] = at('FT').split('-').map(Number);
  const tov = +summary.boxscore.teams.find(t => String(t.team.id) === teamId).statistics.find(s => s.name === 'totalTurnovers').displayValue;
  return { pts: +at('PTS'), fgm, fga, tpm, tpa, ftm, fta, orb: +at('OREB'), drb: +at('DREB'), ast: +at('AST'), tov, stl: +at('STL'), blk: +at('BLK'), pf: +at('PF') };
}
const plays = (app, summary) => summary.plays.map(p => app.eval('norm')(p));
const play = (period, clock, teamId, value = 0) => ({ period, clock, teamId, scoring: value > 0, value, type: '', text: '' });

// ---- helpers and the hand-built game -----------------------------------------------------------------------------
test('game time helpers: elapsed seconds, labels and clock formats', async () => {
  const app = await bootReady();
  const f = n => app.eval(n);
  assert.equal(f('clockSecs')('10:15'), 615);
  assert.equal(f('clockSecs')('19.7'), 19.7);
  assert.equal(f('clockSecs')('0.0'), 0);
  assert.equal(f('elapsedAt')(1, '12:00'), 0);
  assert.equal(f('elapsedAt')(2, '10:15'), 825);
  assert.equal(f('elapsedAt')(4, '0.0'), 2880);
  assert.equal(f('elapsedAt')(5, '5:00'), 2880);
  assert.equal(f('elapsedAt')(5, '2:30'), 3030);
  assert.equal(f('elapsedAt')(6, '5:00'), 3180);
  assert.equal(f('timeLabel')(825), 'Q2 10:15');
  assert.equal(f('timeLabel')(720), 'Q1 0:00');
  assert.equal(f('timeLabel')(3030), 'OT 2:30');
  assert.equal(f('timeLabel')(3200), '2OT 4:40');
  assert.equal(f('fmtDur')(353), '5:53');
});

test('flowOf on a hand-built first quarter: lead changes, ties, leads, runs, time in the lead', async () => {
  const app = await bootReady();
  const A = '1', H = '2';
  const seq = [play(1, '11:00', A, 2), play(1, '10:00', H, 3), play(1, '9:00', H, 2), play(1, '8:00', A, 3), play(1, '7:00', A, 2),
    play(1, '6:00', A, 3), play(1, '5:30', A, 2), play(1, '0.0', null)];
  const f = plain(app.eval('flowOf')(seq, A, H));
  assert.deepEqual(f.pts.map(p => [p.t, p.a, p.h]), [[0, 0, 0], [60, 2, 0], [120, 2, 3], [180, 2, 5], [240, 5, 5], [300, 7, 5], [360, 10, 5], [390, 12, 5]]);
  assert.equal(f.changes, 2);                                         // A led, H led, (tie), A led
  assert.equal(f.ties, 1);
  assert.deepEqual([f.lead.a.m, f.lead.a.t, f.lead.h.m, f.lead.h.t], [7, 390, 3, 180]);
  assert.deepEqual([f.run.a.pts, f.run.a.t0, f.run.a.t1, f.run.h.pts, f.run.h.t0, f.run.h.t1], [10, 240, 390, 5, 120, 180]);
  assert.deepEqual([f.time.a, f.time.h, f.time.tied], [480, 120, 120]);
  assert.equal(f.time.a + f.time.h + f.time.tied, 720);
  assert.deepEqual(f.eoq.map(e => [e.q, e.a, e.h]), [[1, 12, 5]]);
  assert.deepEqual([f.periods, f.T, f.tEnd], [1, 2880, 720]);
});

test('flowOf adds overtime to the time axis and ignores ESPN’s running scores', async () => {
  const app = await bootReady();
  const A = '1', H = '2';
  const wrong = { ...play(4, '1:00', A, 2), away: 999, home: 0 };      // a bad running score on the play
  const seq = [play(1, '6:00', H, 2), wrong, play(5, '4:00', H, 3), play(5, '0.0', null)];
  const f = plain(app.eval('flowOf')(seq, A, H));
  assert.deepEqual(f.pts.at(-1), { t: 2880 + 60, a: 2, h: 5 }, 'the bad running score on the play changes nothing');
  assert.deepEqual([f.periods, f.T], [5, 3180]);
  assert.equal(f.eoq.length, 5);
});

// ---- real games --------------------------------------------------------------------------------------------------
for (const id of [REG, OT, CLOSE]) {
  test('real game ' + id + ': timeline and per-quarter stats match the official line score and box score', async () => {
    const app = await bootReady({ routes: routesFor(id) });
    const s = fixture('summary-' + id), t = truth(s), ps = plays(app, s);
    const f = plain(app.eval('flowOf')(ps, t.aId, t.hId)), qs = plain(app.eval('quarterStats')(ps, t.aId, t.hId));
    assert.deepEqual([f.pts.at(-1).a, f.pts.at(-1).h], [t.final.a, t.final.h], 'timeline ends at the final score');
    for (const [key, tid] of [['a', t.aId], ['h', t.hId]]) {
      assert.deepEqual(qs[tid].map(d => d.pts), t.lines[key], key + ' points by period equal the official line score');
      const tot = plain(app.eval('sumStats')(qs[tid])), box = boxTotals(s, tid);
      const diffs = KEYS.filter(k => tot[k] !== box[k]).map(k => k + ' ' + tot[k] + ' vs box ' + box[k]);
      assert.deepEqual(diffs, [], tid + ' totals from plays vs box score');
    }
    assert.equal(f.periods, t.lines.a.length);
    assert.equal(f.eoq.length, t.lines.a.length, 'every period completed');
    const cum = k => t.lines[k].reduce((acc, v) => [...acc, (acc.at(-1) || 0) + v], []);
    assert.deepEqual(f.eoq.map(e => e.a), cum('a'));
    assert.deepEqual(f.eoq.map(e => e.h), cum('h'));
  });

  test('real game ' + id + ': lead changes, ties, leads, runs and time in the lead match an independent calculation', async () => {
    const app = await bootReady({ routes: routesFor(id) });
    const s = fixture('summary-' + id), t = truth(s);
    const f = plain(app.eval('flowOf')(plays(app, s), t.aId, t.hId));
    assert.equal(f.changes, t.changes);
    assert.equal(f.ties, t.ties);
    assert.deepEqual([f.lead.a.m, f.lead.h.m], [t.lead.a, t.lead.h]);
    assert.deepEqual([f.run.a.pts, f.run.h.pts], [t.run.a, t.run.h]);
    for (const k of ['a', 'h', 'tied']) assert.ok(Math.abs(f.time[k] - t.time[k]) <= 3, k + ' ' + f.time[k] + ' vs ' + t.time[k]);   // by the second
    assert.ok(Math.abs(f.time.a + f.time.h + f.time.tied - f.tEnd) < 1e-6);
    assert.equal(f.tEnd, t.end);
  });
}

test('known facts of DET @ ATL (checked by hand against the box score)', async () => {
  const app = await bootReady({ routes: routesFor(REG) });
  const s = fixture('summary-' + REG), t = truth(s);
  const f = plain(app.eval('flowOf')(plays(app, s), t.aId, t.hId));
  assert.deepEqual([f.changes, f.ties, f.lead.a.m, f.lead.h.m, f.run.h.pts], [6, 5, 13, 13, 18]);
  assert.deepEqual(f.eoq.map(e => e.h - e.a), [3, -1, -11, 10]);       // ATL +3 after Q1, DET +1, DET +11, ATL +10
});

// ---- the Flow pane -----------------------------------------------------------------------------------------------
test('Flow tab: legend, two charts, facts and quarter tables from the plays already loaded', async () => {
  const app = await boot({ hash: '#g=' + REG + '&t=flow', routes: routesFor(REG) });
  await app.settle(() => app.$$('#flow .qt').length === 2);
  assert.equal(app.$('#gameView').dataset.tab, 'flow');
  assert.equal(app.$('#tabs button[data-tab=flow]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(app.$$('#flow .fl-legend span').map(x => x.textContent), ['DET 97', 'ATL 107']);
  assert.equal(app.$$('#flow svg.fl-svg:not([data-stat])').length, 2);
  assert.equal(app.$$('#flow svg.fl-svg:not([data-stat]) path[stroke]').length >= 2, true);
  assert.deepEqual(app.$$('#flow .fact .k').map(x => x.textContent), ['Lead changes', 'Largest lead', 'Longest run', 'Time in lead', 'End of quarter', 'Comeback']);
  assert.match(app.$$('#flow .fact .v')[0].textContent, /^6 · tied 5 times$/);
  assert.match(app.$$('#flow .fact .v')[5].textContent, /^ATL won after trailing by 13$/);
  const heads = Array.from(app.$$('#flow .qt')[0].querySelectorAll('th'), th => th.textContent);
  assert.deepEqual(heads, ['DET', 'Q1', 'Q2', 'Q3', 'Q4', 'Tot']);
  const row = (tbl, label) => Array.from(Array.from(tbl.querySelectorAll('tbody tr')).find(r => r.children[0].textContent === label).children, td => td.textContent).slice(1);
  assert.deepEqual(row(app.$$('#flow .qt')[0], 'PTS'), ['26', '26', '33', '12', '97']);
  assert.deepEqual(row(app.$$('#flow .qt')[1], 'PTS'), ['29', '22', '23', '33', '107']);
  assert.equal(row(app.$$('#flow .qt')[0], 'FG').at(-1), '36-85');
  assert.equal(row(app.$$('#flow .qt')[0], 'TO').at(-1), '17');
  assert.deepEqual(app.calls.map(c => c.key).sort(), ['scoreboard', 'summary:' + REG], 'no requests beyond the usual ones');
  assert.ok(app.$$('#flow .qt')[0].querySelector('td.qw'), 'the quarter winner’s points are bold');
});

test('Flow tab on an overtime game: an OT column and axis, and the comeback fact', async () => {
  const app = await boot({ hash: '#g=' + OT + '&t=flow', routes: routesFor(OT) });
  await app.settle(() => app.$$('#flow .qt').length === 2);
  assert.deepEqual(Array.from(app.$$('#flow .qt')[0].querySelectorAll('th'), th => th.textContent), ['NO', 'Q1', 'Q2', 'Q3', 'Q4', 'OT', 'Tot']);
  assert.ok(app.$$('#flow svg.fl-svg:not([data-stat]) text').some(t => t.textContent === 'OT'));
  assert.match(app.$$('#flow .fact .v').at(-1).textContent, /DEN won after trailing by 23/);
  const eoq = app.$$('#flow .fact').find(x => x.querySelector('.k').textContent === 'End of quarter');
  assert.match(eoq.textContent, /Q4 tied · OT DEN \+6$/);
});

test('both charts have a vertical line at every quarter boundary, drawn over the data', async () => {
  const lines = svg => Array.from(svg.querySelectorAll('line.fl-qline'), l => +l.getAttribute('x1'));
  const X0 = 40, W = 432, at = frac => Math.round((X0 + W * frac) * 10) / 10;
  // regulation: the ends of Q1, Q2, Q3 and Q4 (the right edge)
  const reg = await boot({ hash: '#g=' + REG + '&t=flow', routes: routesFor(REG) });
  await reg.settle(() => reg.$$('#flow svg.fl-svg').length === 3);
  for (const svg of reg.$$('#flow svg.fl-svg')) {
    assert.deepEqual(lines(svg), [at(0.25), at(0.5), at(0.75), at(1)]);
    for (const l of svg.querySelectorAll('line.fl-qline')) assert.equal(l.getAttribute('x1'), l.getAttribute('x2'), 'vertical');
    const kids = Array.from(svg.children), firstLine = kids.findIndex(k => k.querySelector?.('line.fl-qline'));
    const lastData = Math.max(...kids.map((k, i) => (k.tagName === 'path' ? i : -1)));
    assert.ok(firstLine > lastData, 'drawn after every line and fill');
  }
  // the lines span the whole plot area of each chart (the score chart is taller than the margin chart)
  const [score, margin] = reg.$$('#flow svg.fl-svg');
  const span = svg => { const l = svg.querySelector('line.fl-qline'); return [+l.getAttribute('y1'), +l.getAttribute('y2')]; };
  assert.deepEqual(span(score), [10, 166]);
  assert.deepEqual(span(margin), [8, 108]);
  // overtime: Q1..Q4 ends, but not the end of the extra period (that is the plot's edge); the axis is 3180 s long
  const ot = await boot({ hash: '#g=' + OT + '&t=flow', routes: routesFor(OT) });
  await ot.settle(() => ot.$$('#flow svg.fl-svg').length === 3);
  for (const svg of ot.$$('#flow svg.fl-svg')) assert.deepEqual(lines(svg), [0.25, 0.5, 0.75, 1].map(f => at(f * 2880 / 3180)));
  // a game in progress still shows all four quarters
  const live = await boot({ hash: '#g=401910030&t=flow' });
  await live.settle(() => live.$$('#flow svg.fl-svg').length === 3);
  for (const svg of live.$$('#flow svg.fl-svg')) assert.equal(lines(svg).length, 4);
});

test('hovering or touching a chart shows the score at that moment and a cursor on both charts', async () => {
  const app = await boot({ hash: '#g=' + REG + '&t=flow', routes: routesFor(REG) });
  await app.settle(() => app.$$('#flow svg.fl-svg:not([data-stat])').length === 2);
  const svgs = app.$$('#flow svg.fl-svg:not([data-stat])');
  svgs.forEach(s => (s.getBoundingClientRect = () => ({ left: 0, width: 480, top: 0, height: 190 })));
  const move = (x, type = 'pointermove') => svgs[0].dispatchEvent(new app.window.MouseEvent(type, { clientX: x, bubbles: true }));
  move(40 + 432 * 0.5);                                              // halfway through the game: end of Q2
  const readout = app.$('#flow .fl-readout').textContent;
  assert.equal(readout, 'Q2 0:00 · DET 52–51 ATL · DET +1');          // the end-of-Q2 score, as in the facts
  assert.deepEqual(app.$$('#flow svg.fl-svg:not([data-stat]) .fl-cursor').map(c => c.getAttribute('visibility')), ['visible', 'visible']);
  assert.equal(app.$$('#flow .fl-cursor')[0].getAttribute('x1'), app.$$('#flow .fl-cursor')[1].getAttribute('x1'));
  move(0, 'pointerleave');
  assert.equal(app.$('#flow .fl-readout').textContent, '');
  assert.deepEqual(app.$$('#flow svg.fl-svg:not([data-stat]) .fl-cursor').map(c => c.getAttribute('visibility')), ['hidden', 'hidden']);
});

test('tabs: Game flow is a third tab; it is saved in the URL and restored', async () => {
  const app = await boot({ hash: '#g=' + REG, routes: routesFor(REG) });
  await app.settle(() => app.$$('#flow .qt').length === 2);
  assert.equal(app.$('#gameView').dataset.tab, 'plays');
  assert.deepEqual(app.$$('#tabs button').map(b => b.textContent), ['Play-by-play', 'Box score', 'Game flow', 'Shots']);
  app.$('#tabs button[data-tab=flow]').click();
  assert.equal(app.window.location.hash, '#g=' + REG + '&t=flow');
  app.$('#tabs button[data-tab=box]').click();
  assert.equal(app.window.location.hash, '#g=' + REG + '&t=box');
  app.$('#tabs button[data-tab=plays]').click();
  assert.equal(app.window.location.hash, '#g=' + REG);
});

test('a game that has not started shows a placeholder instead of charts', async () => {
  const app = await boot({ hash: '#g=401910034' });
  await app.settle(() => /hasn’t started/.test(app.$('#status').textContent));
  assert.match(app.$('#flow').textContent, /Charts appear once the game starts/);
  assert.equal(app.$$('#flow svg').length, 0);
});

test('live game: the flow follows lightweight updates (scores are sums of scoring plays)', async () => {
  const G = '401910032';
  const routes = { ...defaultRoutes(), ['core:plays:' + G]: 'core-plays-' + G, ['core:status:' + G]: 'core-status-' + G };
  const app = await boot({ hash: '#g=' + G + '&t=flow', routes });
  await app.settle(() => app.$$('#list li').length === 129 && app.$$('#flow .qt').length === 2);
  const legend = () => app.$$('#flow .fl-legend b').map(b => +b.textContent);
  const before = legend();
  await app.eval('loadPBP()');                                       // lightweight tick: 9 new plays
  await app.settle(() => app.$$('#list li').length === 138);
  const core = fixture('core-plays-' + G).items;
  const sum = id => core.filter(p => p.scoringPlay && p.team.$ref.includes('/teams/' + id + '?')).reduce((a, p) => a + p.scoreValue, 0);
  const t = [app.eval('state.away.id'), app.eval('state.home.id')];
  assert.deepEqual(legend(), t.map(sum));
  assert.ok(legend().some((v, i) => v > before[i]), 'the score moved with the new plays');
  const totalPts = app.$$('#flow .qt').map(tb => +Array.from(Array.from(tb.querySelectorAll('tbody tr')).find(r => r.children[0].textContent === 'PTS').children).at(-1).textContent);
  assert.deepEqual(totalPts, legend());
  const labels = Array.from(app.$$('#flow svg.fl-svg:not([data-stat])')[0].querySelectorAll('text'), t => t.textContent).filter(t => /^Q\d$/.test(t));
  assert.deepEqual(labels, ['Q1', 'Q2', 'Q3', 'Q4'], 'the whole game is on the axis');
  const x = app.$('#flow svg.fl-svg:not([data-stat]) path[stroke]').getAttribute('d');
  assert.match(x, /^M[\d.]+,[\d.]+( H[\d.]+ V[\d.]+)+ H[\d.]+$/, 'a stepped line');
});

test('team colours: dark ones are lifted on a dark background, look-alike teams get a different colour', async () => {
  const app = await bootReady();
  const tc = app.eval('teamColors');
  const alike = tc({ color: '#0c2340' }, { color: '#0e2240' });
  assert.notEqual(alike.a, alike.h);
  const a = tc({ color: '#98002e' }, { color: '#1d428a' });
  assert.deepEqual([a.a, a.h].map(c => /^#[0-9a-f]{6}$/.test(c)), [true, true]);
  assert.match(tc({}, {}).a, /^#[0-9a-f]{6}$/, 'missing colours get defaults');
});

// ---- cards and day highlights ------------------------------------------------------------------------------------
test('home: game cards get a margin sparkline; compact flows are cached with finals', async () => {
  const app = await boot({ hash: '' });
  await app.settle(() => app.$$('#homeGames .gc').length === 7 && /updated/.test(app.$('#homeStatus').textContent));
  const withSpark = app.$$('#homeGames .gc').filter(c => c.querySelector('svg.spark'));
  assert.equal(withSpark.length, 5, 'one per started game; none for upcoming games');
  assert.equal(app.$$('#homeGames .gc')[5].querySelector('svg.spark'), null);
  const cached = JSON.parse(app.window.localStorage.getItem('nbapbp.box.' + REG));
  assert.equal(cached.flow.v, 1);
  assert.equal(cached.flow.a, 97); assert.equal(cached.flow.h, 107);
  assert.ok(cached.flow.ms.length === 97 && cached.flow.ms.at(-1) === -10, 'a margin every 30 s, ending ATL +10');
  assert.ok(JSON.stringify(cached.flow).length < 2500, 'small enough to keep for every final');
});

test('home: game flow highlights name real games and open them', async () => {
  const app = await boot({ hash: '' });
  await app.settle(() => app.$$('#homeGames .gc').length === 7 && app.$$('#homeFlow .hfi').length > 0);
  const items = Object.fromEntries(app.$$('#homeFlow .hfi').map(b => [b.querySelector('.k').textContent, b.querySelector('.v').textContent]));
  assert.equal(items['Biggest comeback'], 'ATL trailed by 13 · DET @ ATL');
  assert.match(items['Longest run'], /^ATL 18–0 · DET @ ATL$/);
  // most lead changes across the five started games, by an independent count
  const counts = ['401910029', '401910030', '401910031', '401910032', '401910033'].map(id => [id, truth(fixture('summary-' + id)).changes]);
  const best = Math.max(...counts.map(c => c[1]));
  assert.match(items['Most lead changes'], new RegExp('^' + best + ' · '));
  app.$$('#homeFlow .hfi').find(b => /comeback/i.test(b.textContent)).click();
  await app.settle(() => /g=401910029/.test(app.window.location.hash));
});

test('final games cached before game flow existed are fetched once more to add it', async () => {
  const old = { final: true, at: 1, rows: [{ g: REG, tm: 'ATL', op: 'DET', home: true, name: 'X Y', short: 'X. Y', min: 30, pts: 10, reb: 1, ast: 1, stl: 0, blk: 0, tov: 0, orb: 0, pm: 0, fgm: 4, fga: 9, tpm: 0, tpa: 0, ftm: 2, fta: 2, gmsc: 5, ts: 50 }] };
  const app = await boot({ hash: '#v=leaders', storage: { ['nbapbp.box.' + REG]: old } });
  await app.settle(() => /updated/.test(app.$('#ldStatus').textContent));
  assert.equal(app.calls.filter(c => c.key === 'summary:' + REG).length, 1, 'refetched once');
  assert.equal(JSON.parse(app.window.localStorage.getItem('nbapbp.box.' + REG)).flow.v, 1);
  // and with the flow stored, a reload does not fetch the final again
  const entry = JSON.parse(app.window.localStorage.getItem('nbapbp.box.' + REG));
  const again = await boot({ hash: '#v=leaders', storage: { ['nbapbp.box.' + REG]: entry } });
  await again.settle(() => /updated/.test(again.$('#ldStatus').textContent));
  assert.equal(again.calls.filter(c => c.key === 'summary:' + REG).length, 0);
});

test('team colours: real pairs keep their own colours on a dark background (only near-identical colours are swapped)', async () => {
  const app = await bootReady({ dark: true });
  const tc = app.eval('teamColors');
  for (const [a, h] of [['#4e008e', '#008348'], ['#860038', '#1d428a'], ['#98002e', '#007ac1']]) {
    const c = plain(tc({ color: a }, { color: h })), ref = plain(tc({ color: a }, { color: '#ff0000' }));
    const home = plain(tc({ color: '#ffffff' }, { color: h })).h;
    assert.equal(c.h, home, 'home keeps its own (lifted) colour next to ' + a);
    assert.equal(c.a, ref.a);
  }
  const navy = plain(tc({ color: '#1d428a' }, { color: '#0c2340' }));
  assert.notEqual(navy.a, navy.h, 'NY and IND navies are still told apart');
});

// ---- stat lines: cumulative counts and rolling percentages ---------------------------------------------------------
test('stat lines: the rolling 3P% and cumulative steals match an independent count of the raw plays', async () => {
  const app = await bootReady({ routes: routesFor(REG) });
  const raw = fixture('summary-' + REG).plays;
  const ids = [...new Set(raw.filter(p => p.team).map(p => p.team.id))];
  const a = ids[0], h = ids[1];
  const plays = raw.map(p => ({ id: p.id, text: p.text, type: p.type.text, period: p.period.number, clock: p.clock.displayValue, teamId: p.team?.id ?? null,
    scoring: !!p.scoringPlay, value: p.scoreValue || 0, shoot: !!p.shootingPlay, att: p.pointsAttempted || 0 }));
  const run = (stat, win) => plain(app.eval('statSeries')(plays, a, h, app.eval('FLOW_STATS').find(s => s.k === stat), win));
  for (const team of [a, h]) {
    const tries = raw.filter(p => p.team?.id === team && p.shootingPlay && p.pointsAttempted === 3 && !(p.type.text === 'Heave Jump Shot' && !p.scoringPlay)).map(p => +!!p.scoringPlay);
    const last10 = tries.slice(-10), want = 100 * last10.reduce((x, y) => x + y, 0) / last10.length;
    const s = run('tp', 10)[team];
    assert.equal(s.length, tries.length - 2, 'a point from the third attempt on');
    assert.ok(Math.abs(s.at(-1).v - want) < 1e-9);
    assert.ok(Math.abs(run('tp', 0)[team].at(-1).v - 100 * tries.reduce((x, y) => x + y, 0) / tries.length) < 1e-9, 'the whole-game window is the game 3P%');
    assert.ok(s.every((p, i) => i === 0 || p.t >= s[i - 1].t), 'time never goes backwards');
  }
  const qs = plain(app.eval('quarterStats')(plays, a, h));
  for (const team of [a, h]) {
    const total = k => qs[team].reduce((x, q) => x + q[k], 0);
    assert.equal(run('stl', 0)[team].at(-1).v, total('stl'));
    assert.equal(run('reb', 0)[team].at(-1).v, total('orb') + total('drb'));
    assert.equal(run('stl', 0)[team][0].v, 0, 'counts start at zero');
  }
});

test('stat chart: 3P% rolling 10 by default; the stat and window are chosen on the chart and kept in the URL', async () => {
  const app = await boot({ hash: '#g=' + REG + '&t=flow', routes: routesFor(REG) });
  await app.settle(() => app.$$('#flow svg[data-stat]').length === 1);
  assert.equal(app.$('#flow svg[data-stat]').dataset.stat, 'tp');
  assert.equal(app.$('#flow select[aria-label="Stat"]').value, 'tp');
  assert.deepEqual(app.$$('#flow .fl-stat .seg button').map(b => b.textContent), ['Last 5', 'Last 10', 'Last 20', 'Game']);
  assert.equal(app.$('#flow .fl-stat .seg button[aria-pressed=true]').textContent, 'Last 10');
  assert.equal(app.$('#flow .fl-kind').textContent, 'Moving average · last 10 attempts');
  assert.doesNotMatch(app.window.location.hash, /fs=|fw=/);
  app.$$('#flow .fl-stat .seg button')[3].click();
  await app.settle(() => /fw=all/.test(app.window.location.hash));
  assert.equal(app.$('#flow .fl-stat .seg button[aria-pressed=true]').textContent, 'Game');
  assert.equal(app.$('#flow .fl-kind').textContent, 'Cumulative · whole game so far');
  const sel = app.$('#flow select[aria-label="Stat"]');
  sel.value = 'stl'; sel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await app.settle(() => app.$('#flow svg[data-stat]').dataset.stat === 'stl');
  assert.match(app.window.location.hash, /fs=stl/);
  assert.equal(app.$$('#flow .fl-stat .seg button').length, 0, 'counts have no window');
  assert.equal(app.$('#flow .fl-kind').textContent, 'Running total');
  assert.equal(app.$$('#flow svg[data-stat] path[stroke]').length >= 2, true);
  const again = await boot({ hash: '#g=' + REG + '&t=flow&fs=ft&fw=5', routes: routesFor(REG) });
  await again.settle(() => again.$$('#flow svg[data-stat]').length === 1);
  assert.equal(again.$('#flow select[aria-label="Stat"]').value, 'ft');
  assert.equal(again.$('#flow .fl-stat .seg button[aria-pressed=true]').textContent, 'Last 5');
});

test('stat chart: hovering reads both teams at that moment and does not disturb the score readout', async () => {
  const app = await boot({ hash: '#g=' + REG + '&t=flow&fs=ast', routes: routesFor(REG) });
  await app.settle(() => app.$$('#flow svg[data-stat]').length === 1);
  const svg = app.$('#flow svg[data-stat]');
  svg.getBoundingClientRect = () => ({ left: 0, width: 480, top: 0, height: 150 });
  svg.dispatchEvent(new app.window.MouseEvent('pointermove', { clientX: 40 + 432, bubbles: true }));      // the end of the game
  const t = app.$('#flow .fl-sreadout').textContent;
  assert.match(t, /^Q4 0:00 · \w+ \d+ · \w+ \d+$/);
  const qs = app.eval('quarterStats')(app.eval('state.plays'), app.eval('state.away.id'), app.eval('state.home.id'));
  const ast = id => qs[id].reduce((x, q) => x + q.ast, 0);
  assert.ok(t.includes(app.eval('state.away.abbr') + ' ' + ast(app.eval('state.away.id'))));
  assert.equal(app.$('#flow > .fl-root > .fl-readout').textContent, '');
  assert.equal(svg.querySelector('.fl-cursor').getAttribute('visibility'), 'visible');
});
