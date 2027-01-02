// Loads index.html in jsdom with fetch stubbed to serve test/fixtures/*.json.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { afterEach } from 'node:test';

const open = new Set();
afterEach(() => { for (const w of open) w.close(); open.clear(); });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const HTML = readFileSync(join(ROOT, 'index.html'), 'utf8');
export const fixture = name => JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', name + '.json'), 'utf8'));

// Default routes: scoreboard + every summary fixture by event id. Override per test with `routes`.
export function defaultRoutes() {
  const r = { scoreboard: 'scoreboard', standings: 'standings', 'standings:3': 'standings-div' };
  for (const id of ['401910029', '401910030', '401910031', '401910032', '401910033', '401910034']) r['summary:' + id] = 'summary-' + id;
  return r;
}

export const DEFAULT_INDEX = { v: 1, current: 2027, seasons: [{ year: 2027, label: '2026-27', through: null, games: 0, players: 0, updated: '2026-11-23' }] };

// Returned by a route function: the request never completes (until the page aborts it)
export const HANG = Symbol('hang');

// Same-origin data files (the page fetches them relative: data/season-best.json) route as `data:<file>`.
const routeKey = url => {
  const u = new URL(url, 'https://nsanders.me/nba-gameday/');
  if (u.hostname === 'nsanders.me' && u.pathname.replace(/index\.html$/, '') === '/nba-gameday/') return 'page';      // the page's own HTML
  if (u.hostname === 'nsanders.me' && u.pathname.includes('/data/')) return 'data:' + u.pathname.split('/data/')[1].replace(/^2027\//, '');   // season folders: 2027 (the current one) keeps the short keys, others are `data:<year>/<file>`
  const core = u.pathname.match(/\/events\/(\d+)\/competitions\/\d+\/(plays|status)$/);
  if (core) return 'core:' + core[2] + ':' + core[1];
  if (u.pathname.endsWith('/standings')) return 'standings' + (u.searchParams.get('level') ? ':' + u.searchParams.get('level') : '');
  if (u.pathname.endsWith('/scoreboard')) return 'scoreboard' + (u.searchParams.get('dates') ? ':' + u.searchParams.get('dates') : '');
  if (u.pathname.endsWith('/summary')) return 'summary:' + u.searchParams.get('event');
  return url;
};

// serve one page of a full core-API play list, like the real endpoint (1-based `page`, `limit` per page)
function page(all, q) {
  const limit = +q.get('limit') || 25, p = +q.get('page') || 1, count = all.items.length;
  return { count, pageIndex: p, pageSize: limit, pageCount: Math.ceil(count / limit), items: all.items.slice((p - 1) * limit, p * limit) };
}

// Default hash opens the live OKC@MIA game (the page itself lands on home); pass hash: '' for home, '#v=game' for the games grid.
// sw: { regs: [{ scope, script }], controlled, caches: [names] } fakes the service worker API; session presets sessionStorage.
export async function boot({ hash = '#g=401910030', routes = defaultRoutes(), storage = {}, session = {}, sw = null, narrow = false, dark = false } = {}) {
  const calls = [], delays = [], pageCalls = [], swLog = { unregistered: [], deleted: [] };
  let closed = false, reloads = 0;
  // jsdom cannot navigate: location.reload() reports "Not implemented: navigation"; count those as reloads
  const vc = new VirtualConsole().sendTo(console, { omitJSDOMErrors: true });
  vc.on('jsdomError', e => { if (/Not implemented: navigation/.test(e.message)) reloads++; else console.error(e); });
  const dom = new JSDOM(HTML, {
    url: 'https://nsanders.me/nba-gameday/' + hash,
    virtualConsole: vc,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(w) {
      const st = w.setTimeout.bind(w);
      w.setTimeout = (fn, ms, ...rest) => { if (fn?.name) delays.push({ fn: fn.name, ms }); return st(fn, ms, ...rest); };   // named polling functions only
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, JSON.stringify(v));
      for (const [k, v] of Object.entries(session)) w.sessionStorage.setItem(k, v);
      if (narrow || dark) w.matchMedia = q => ({ matches: (narrow && /max-width/.test(q)) || (dark && /prefers-color-scheme: ?dark/.test(q)), media: q, addEventListener() {} });    // narrow: a phone-sized screen; dark: dark mode
      if (sw) {
        Object.defineProperty(w.navigator, 'serviceWorker', { configurable: true, value: {
          controller: sw.controlled ? { state: 'activated' } : null,
          getRegistrations: async () => sw.error ? Promise.reject(new Error(sw.error)) : sw.regs.map(r => ({ scope: r.scope, active: { scriptURL: r.script },
            unregister: async () => { swLog.unregistered.push(r.scope); return true; } })) } });
        w.caches = { keys: async () => sw.caches || [], delete: async n => { swLog.deleted.push(n); return true; } };
      }
      w.fetch = async (url, opts) => {
        if (closed) return new Promise(() => {});        // window closed: leave the request hanging
        const key = routeKey(String(url));
        if (key === 'page') {                           // routes.page: HTML text, or a function returning it; absent = 404
          pageCalls.push({ opts, url: String(url) });
          const html = typeof routes.page === 'function' ? routes.page() : routes.page;
          if (typeof html !== 'string') return { ok: false, status: 404, text: async () => '' };
          return { ok: true, status: 200, headers: { get: () => null }, text: async () => html };
        }
        calls.push({ key, opts, url: String(url) });
        let name = routes[key];
        if (key === 'data:seasons.json' && name === undefined) name = DEFAULT_INDEX;
        // a route may be a function (URL, fetch options) -> fixture name | body | HANG, to simulate stale or hung responses
        if (typeof name === 'function') name = name(new URL(String(url), 'https://nsanders.me/'), opts);
        if (name === HANG) return new Promise((_, rej) => opts?.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
        if (!name) return { ok: false, status: 404, json: async () => ({}) };
        let body = typeof name === 'string' ? fixture(name) : name;
        if (key.startsWith('core:plays:')) body = page(body, new URL(String(url), 'https://nsanders.me/').searchParams);
        const text = JSON.stringify(body);
        return { ok: true, status: 200, headers: { get: h => (h.toLowerCase() === 'content-length' ? String(Math.round(text.length / 8)) : null) },
          text: () => (closed ? new Promise(() => {}) : Promise.resolve(text)) };
      };
    },
  });
  const w = dom.window;
  open.add(w);
  const close = w.close.bind(w);
  w.close = () => { closed = true; close(); };
  const app = {
    window: w, document: w.document, calls, pageCalls, delays, routes, swLog, reloads: () => reloads,
    $: s => w.document.querySelector(s),
    $$: s => [...w.document.querySelectorAll(s)],
    // top-level `const`/`function`s in the page script live in the global lexical scope; eval reaches them
    eval: code => w.eval(code),
    async settle(until = () => true, ms = 2000) {
      const end = Date.now() + ms;
      do { await new Promise(r => setTimeout(r, 5)); } while (!until() && Date.now() < end);
      if (!until()) throw new Error('settle(): condition not met within ' + ms + 'ms');
    },
    close: () => w.close(),
  };
  return app;
}
