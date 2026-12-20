#!/usr/bin/env node
// Runs the real db.ts, librarySync.ts and LibraryService beside LibrarySync.tla, on every distinct step TLC found.
//
// A device's step needs only that device's code: the bridge builds its IndexedDB (fake-indexeddb) and, when the
// model has a sync running, drives the real syncLibrary to the same request, then takes the step and reads the
// stores back. A server's step runs the real LibraryService on a library.json made from the model's server.
// Steps whose device (or server) looks the same before and after are compared once.
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { loadTypeScript } from '../../scripts/load-ts.mjs';

const root = process.env.CODE_ROOT;
loadTypeScript(root);
await import('fake-indexeddb/auto');
// Writes stamp Date.now(): the model's clock. request()'s deadline is the model's GiveUp, so long timers never fire.
let clock = 1;
Date.now = () => clock;
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => (ms >= 5000 ? { unref() {}, ref() {} } : realSetTimeout(fn, ms, ...rest));
const load = (path) => import(pathToFileURL(join(root, path)).href);
const { db, docs, positions, pendingChange } = await load('apps/web/src/lib/db.ts');
const { syncLibrary } = await load('apps/web/src/lib/librarySync.ts');
const { LibraryService } = await load('apps/web/vite.library.ts');

// The network: each request waits at a gate until the bridge answers it ---------------------------------
let gate = null;
let woke = null;
globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
  gate = { path: String(url).replace('/api/library', ''), body: JSON.parse(init.body), resolve, reject };
  init.signal?.addEventListener('abort', () => reject(init.signal.reason));
  woke?.();
});
let running = null;
let rounds = 0;
/** Until the code waits on the network again, or the sync has ended. */
async function settle() {
  if (!gate && running) await new Promise((done) => { woke = done; running.then(done, done); });
  woke = null;
  if (gate?.path === '/sync' && !gate.tokens) {
    rounds++;
    // The code is waiting on this request: the outbox holds what getAll read, so these tokens are the request's.
    gate.tokens = new Set((await (await db()).getAll('outbox')).map((x) => x.token));
  }
}
function start() { rounds = 0; running = syncLibrary().finally(() => { running = null; }); return settle(); }
function answer(body) { const g = gate; gate = null; g.resolve(Response.json(body)); return settle(); }
async function stop() {
  if (gate) { const g = gate; gate = null; g.reject(new DOMException('The server did not answer in time.', 'TimeoutError')); }
  if (running) await running;
}

// Records as the code keeps them -----------------------------------------------------------------------
const doc = (t) => ({ id: 'd', title: 'd', text: `copy ${t}`, source: 'paste', domain: 'Pasted text', voice: null, chars: 6, createdAt: 1, updatedAt: t });
const pos = (t, r) => ({ docId: 'd', index: 0, offset: 0, fraction: 0.5, total: 10, updatedAt: t, ...(r > 0 ? { reads: r } : {}) });
const NONE = { k: 'none', t: 0, r: 0, out: false };
const change = (e) => (e.k === 'doc' ? { kind: 'doc', record: doc(e.t) } : e.k === 'delete' ? { kind: 'delete', docId: 'd' } : e.k === 'position' ? { kind: 'position', record: pos(e.t, e.r) } : null);
const wire = (c) => (!c ? { k: 'none', t: 0, r: 0 } : c.kind === 'doc' ? { k: 'doc', t: c.record.updatedAt, r: 0 } : c.kind === 'delete' ? { k: 'delete', t: 0, r: 0 } : { k: 'position', t: c.record.updatedAt, r: c.record.reads ?? 0 });
const copyOf = (rec) => (rec.text === `copy ${rec.updatedAt}` ? rec.updatedAt : `a copy stamped ${rec.updatedAt} that holds "${rec.text}"`);
const manifest = (m) => ({ docs: m.doc ? [{ id: 'd', updatedAt: m.doc }] : [], positions: m.pos.t ? [pos(m.pos.t, m.pos.r)] : [], deleted: m.del ? ['d'] : [] });

/** One device in the model's words. */
const device = (s, v) => ({ ldoc: s.ldoc[v], lpos: s.lpos[v], obDoc: s.obDoc[v], obPos: s.obPos[v], phase: s.phase[v], round: s.round[v], req: s.phase[v] === 'sent' ? s.sent[v] : null });
/** The device as the code has it, in the model's words. */
async function observe() {
  const d = await db();
  const [rec, p, ob, op] = await Promise.all([d.get('docs', 'd'), d.get('positions', 'd'), d.get('outbox', 'doc:d'), d.get('outbox', 'position:d')]);
  const out = (x) => gate?.path === '/sync' && gate.tokens.has(x.token);
  const entry = (x) => (x ? { ...wire(x.change), out: out(x) } : NONE);
  const strays = (await d.getAllKeys('outbox')).filter((k) => k !== 'doc:d' && k !== 'position:d').length + (await d.count('docs')) - (rec ? 1 : 0);
  const sent = gate?.path === '/sync' ? gate.body.changes : null;
  return {
    ldoc: rec ? copyOf(rec) : 0,
    lpos: p ? { t: p.updatedAt, r: p.reads ?? 0 } : { t: 0, r: 0 },
    obDoc: entry(ob), obPos: entry(op),
    phase: !running ? 'idle' : gate?.path === '/docs' ? 'asked' : gate ? 'sent' : 'running, not waiting on the network',
    round: running ? rounds : 1,
    req: sent && { doc: wire(sent.find((c) => c.kind !== 'position')), pos: wire(sent.find((c) => c.kind === 'position')) },
    ...(strays ? { strays } : {}),
  };
}

/** Put the code in the model's device state: drive syncLibrary to the same request, then write the stores. */
async function build(P) {
  await stop();
  const d = await db();
  for (const store of ['docs', 'positions', 'outbox', 'meta']) await d.clear(store);
  await d.put('meta', true, 'shared-library-imported');
  const put = (key, e) => d.put('outbox', pendingChange(key, change(e)));
  const request = P.req;
  const queue = async (r) => { if (r.doc.k !== 'none') await put('doc:d', r.doc); if (r.pos.k !== 'none') await put('position:d', r.pos); };
  if (P.phase === 'sent' && P.round === 1) { await queue(request); await start(); }
  else if (P.phase !== 'idle') {
    await start();
    // A first round that leaves the outbox full, so a second one runs.
    if (P.round === 2) { await queue(P.phase === 'sent' ? request : { doc: NONE, pos: { k: 'position', t: 1, r: 0 } }); await answer(manifest({ doc: 0, pos: { t: 0 }, del: false })); }
    // An answer that names a document this device lacks, so it asks for it.
    if (P.phase === 'asked') await answer(manifest({ doc: 1e6, pos: { t: 0 }, del: false }));
  }
  if (P.ldoc) await d.put('docs', doc(P.ldoc));
  if (P.lpos.t) await d.put('positions', pos(P.lpos.t, P.lpos.r));
  for (const [key, e] of [['doc:d', P.obDoc], ['position:d', P.obPos]]) {
    if (e.k === 'none') await d.delete('outbox', key);
    else if (!e.out) await put(key, e);
    // An entry the request carries keeps the token it was sent with.
  }
}
const core = ({ ldoc, lpos, obDoc, obPos, phase, round }) => ({ ldoc, lpos, obDoc, obPos, phase, round });

// The server ------------------------------------------------------------------------------------
let dir;
async function server(s) {
  await writeFile(join(dir, 'library.json'), JSON.stringify({ docs: s.sdoc ? [doc(s.sdoc)] : [], positions: s.spos.t ? [pos(s.spos.t, s.spos.r)] : [], deleted: s.sdel ? ['d'] : [] }));
  return new LibraryService(dir);
}
const ofManifest = (m) => ({ doc: m.docs.find((x) => x.id === 'd')?.updatedAt ?? 0, pos: ((p) => (p ? { t: p.updatedAt, r: p.reads ?? 0 } : { t: 0, r: 0 }))(m.positions.find((x) => x.docId === 'd')), del: m.deleted.includes('d') });

// Compare ------------------------------------------------------------------------------------------
let compared = 0;
const failures = [];
const canon = (x) => JSON.stringify(x, (k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));
const same = (a, b) => canon(a) === canon(b);
const check = (what, code, model) => {
  compared++;
  if (!same(code, model)) failures.push(`${what}\n  code:  ${JSON.stringify(code)}\n  model: ${JSON.stringify(model)}`);
};
const attempt = async (what, fn) => { try { await fn(); } catch (error) { compared++; failures.push(`${what}\n  the code threw: ${error?.stack ?? error}`); } };

const devs = ['A', 'B'];
const actor = (e) => devs.find((v) => !same({ ...device(e.from, v), reading: e.from.reading[v], answer: e.from.answer[v] }, { ...device(e.to, v), reading: e.to.reading[v], answer: e.to.answer[v] }));

const seen = new Set();
const states = new Set();
dir = await mkdtemp(join(tmpdir(), 'formal-library-'));
try {
  for await (const line of createInterface({ input: createReadStream(process.env.EDGES) })) {
    const { action, from, to } = JSON.parse(line);
    if (action === 'Commit') {
      const m = from.air.set.find((x) => !to.air.set.some((y) => same(x, y)));
      const key = JSON.stringify([action, m, from.sdoc, from.spos, from.sdel]);
      if (seen.has(key)) continue;
      seen.add(key);
      await attempt(`Commit ${JSON.stringify(m)} on the server ${JSON.stringify([from.sdoc, from.spos, from.sdel])}`, async () => {
        const service = await server(from);
        const changes = [change(m.doc), change(m.pos)].filter(Boolean);
        const answered = ofManifest(await service.request('/sync', { changes, view: 'manifest' }));
        const kept = ofManifest(await service.request('/sync', { changes: [], view: 'manifest' }));
        check(`Commit ${JSON.stringify(m)} on the server ${JSON.stringify({ doc: from.sdoc, pos: from.spos, del: from.sdel })}`,
          { kept, answer: m.cur ? { ...answered, ok: true } : null },
          { kept: { doc: to.sdoc, pos: to.spos, del: to.sdel }, answer: m.cur ? to.reply[m.dev] : null });
      });
      continue;
    }
    const v = actor({ from, to });
    if (action === 'ServeDocs') {
      const key = JSON.stringify([action, from.sdoc, to.answer[v]]);
      if (seen.has(key)) continue;
      seen.add(key);
      await attempt(`ServeDocs with the server at ${from.sdoc}`, async () => {
        const got = await (await server(from)).request('/docs', { ids: ['d'] });
        check(`ServeDocs with the server at ${from.sdoc}`, got.docs.length ? copyOf(got.docs[0]) : got.missing.includes('d') ? 0 : 'neither sent nor missing', to.answer[v]);
      });
      continue;
    }
    const P = { ...device(from, v), reply: from.reply[v], answer: from.answer[v], now: from.now };
    const T = device(to, v);
    const key = JSON.stringify([action, P, T]);
    if (seen.has(key)) continue;
    seen.add(key);
    const what = `${action} on ${v} from ${JSON.stringify(P)}`;
    await attempt(what, async () => {
      await build(P);
      const before = await observe();
      check(`the code can be put in the state ${JSON.stringify(P)}`, { ...core(before), req: before.req }, { ...core(P), req: P.req });
      if (action === 'ReadLatest') check(`${what}: docs.get`, copyOf(await docs.get('d')), P.ldoc);
      else if (action === 'Put') { clock = P.now + 1; await docs.put(doc(P.now + 1)); }
      else if (action === 'Delete') await docs.delete('d');
      else if (action === 'Listen') { clock = P.now + 1; await positions.put(pos(P.now + 1, 0), { completed: T.lpos.r > P.lpos.r }); }
      else if (action === 'Send') await start();
      else if (action === 'Apply') await answer(manifest(P.reply));
      else if (action === 'Store') await answer(P.answer ? { docs: [doc(P.answer)], missing: [] } : { docs: [], missing: ['d'] });
      else if (action === 'GiveUp') await stop();
      else throw new Error(`the bridge has no way to take the step ${action}`);
      const after = await observe();
      check(what, { ...core(after), ...(T.req ? { req: after.req } : {}), strays: after.strays ?? 0 }, { ...core(T), ...(T.req ? { req: T.req } : {}), strays: 0 });
    });
    // What a person or a timer can do where the model has no step: the code must change nothing.
    const here = JSON.stringify(core(P));
    if (states.has(here)) continue;
    states.add(here);
    const nothing = [];
    if (P.phase !== 'idle') nothing.push(['a sync starts while one runs', () => { syncLibrary(); }]);
    if (!P.ldoc) {
      nothing.push(['a position is saved for a document the device lacks', () => positions.put(pos(P.now + 1, 0), { completed: true })]);
      nothing.push(['a writer reads a document the device lacks', async () => { if (await docs.get('d')) throw new Error('docs.get found it'); }]);
    }
    for (const [label, act] of nothing) {
      await attempt(`${label}, from ${here}`, async () => {
        await build(P);
        const before = await observe();
        clock = P.now + 1;
        await act();
        await settle();
        check(`${label}, from ${here}`, await observe(), before);
      });
    }
  }
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}

if (failures.length > 0) { console.log(`differ ${failures.length} of ${compared}. The first:\n${failures.slice(0, 3).join('\n')}`); process.exit(1); }
console.log(`compared ${compared} steps of db.ts, syncLibrary and LibraryService`);
