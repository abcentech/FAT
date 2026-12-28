/**
 * The family's shared database. It runs on the owner's own Cloudflare account, with a D1 database beside it.
 *
 * It never sees a testimony: each one is locked on the phone first. It checks two things only.
 *   family token   made from the six words on the phone. Needed to read the list or add to it.
 *   remove token   the owner's, or the one kept by the phone that added the entry. Needed to remove it.
 * Only SHA-256 hashes of these are stored. No token can unlock a testimony, because the key is made separately.
 */
const LIMITS = {data: 90000, entries: 5000, perDay: 150, page: 100};
const TABLES = [
  'CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), family TEXT NOT NULL, owner TEXT NOT NULL, at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, ver INTEGER NOT NULL, iv TEXT NOT NULL, data TEXT NOT NULL, remover TEXT NOT NULL, at TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS entries_ver ON entries (ver)',
];
const TOKEN = /^[A-Za-z0-9_-]{43}$/, ID = /^FAT-ADD-[0-9a-f-]{36}$/, B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const NEXT = '(SELECT COALESCE(MAX(ver), 0) + 1 FROM entries)';

const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
/** Compares two hashes. The secrets are long and random, and only their hashes meet here. */
const matches = async (token, stored) => TOKEN.test(token || '') && !!stored && await hash(token) === stored;

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '', allowed = (env.SITES || '').split(' ').includes(origin);
    const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin', ...(allowed && {'Access-Control-Allow-Origin': origin})};
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {...headers, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Remove', 'Access-Control-Max-Age': '86400'}});
    try { return new Response(JSON.stringify(await answer(request, env.DB)), {headers}); }
    catch (err) {
      if (err instanceof Refusal) return new Response(JSON.stringify({error: err.message}), {status: err.status, headers});
      console.error(err?.message);
      return new Response('{"error":"The database had a problem. Try again."}', {status: 500, headers});
    }
  },
};

async function settings(db) {
  try { return await db.prepare('SELECT family, owner FROM settings WHERE id = 1').first(); }
  catch (err) { // The very first call finds no tables, so it makes them.
    if (!/no such table/i.test(String(err?.message) + String(err?.cause?.message))) throw err;
    await db.batch(TABLES.map(sql => db.prepare(sql)));
    return null;
  }
}
async function body(request) {
  const text = await request.text();
  if (text.length > LIMITS.data + 2000) throw new Refusal(413, 'That testimony is too long to add here.');
  try { return JSON.parse(text) || {}; } catch { throw new Refusal(400, 'Not understood.'); }
}

async function answer(request, db) {
  const url = new URL(request.url), route = `${request.method} ${url.pathname}`, set = await settings(db);
  if (route === 'GET /') return {ready: !!set};

  // Works once. Whoever sets the database up is its owner, and nobody can claim it again.
  if (route === 'POST /setup') {
    const {family, owner} = await body(request);
    if (!TOKEN.test(family || '') || !TOKEN.test(owner || '') || family === owner) throw new Refusal(400, 'Not understood.');
    const made = await db.prepare('INSERT OR IGNORE INTO settings (id, family, owner, at) VALUES (1, ?, ?, ?)').bind(await hash(family), await hash(owner), new Date().toISOString()).run();
    if (!made.meta.changes) throw new Refusal(409, 'This database is already set up.');
    return {ready: true};
  }

  if (!set) throw new Refusal(503, 'This database is not set up yet.');
  if (!await matches((request.headers.get('Authorization') || '').replace(/^Bearer /, ''), set.family)) throw new Refusal(401, 'The family words are needed.');

  if (route === 'GET /entries') {
    const after = Math.max(0, parseInt(url.searchParams.get('after'), 10) || 0);
    const {results} = await db.prepare('SELECT id, ver, iv, data, at, gone FROM entries WHERE ver > ? ORDER BY ver LIMIT ?').bind(after, LIMITS.page).all();
    return {entries: results, more: results.length === LIMITS.page};
  }

  if (route === 'POST /entries') {
    const {id, iv, data, remover} = await body(request);
    if (!ID.test(id || '') || !B64.test(iv || '') || iv.length !== 16 || !B64.test(data || '') || !TOKEN.test(remover || '')) throw new Refusal(400, 'Not understood.');
    if (data.length > LIMITS.data) throw new Refusal(413, 'That testimony is too long to add here.');
    const now = new Date(), day = new Date(now - 864e5).toISOString();
    const count = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(at > ?), 0) AS today FROM entries').bind(day).first();
    if (count.n >= LIMITS.entries) throw new Refusal(507, 'The shared database is full.');
    if (count.today >= LIMITS.perDay) throw new Refusal(429, 'Many testimonies were added today. Try again tomorrow.');
    const row = await db.prepare(`INSERT OR IGNORE INTO entries (id, ver, iv, data, remover, at) VALUES (?, ${NEXT}, ?, ?, ?, ?)`).bind(id, iv, data, await hash(remover), now.toISOString()).run();
    // A phone that lost its connection may send the same entry twice. The first one stays.
    if (!row.meta.changes) { const had = await db.prepare('SELECT iv, gone FROM entries WHERE id = ?').bind(id).first(); if (had.gone || had.iv !== iv) throw new Refusal(409, 'That entry is already here.'); }
    return {added: id};
  }

  const id = request.method === 'DELETE' && url.pathname.match(/^\/entries\/([\w-]+)$/)?.[1];
  if (id) {
    const had = await db.prepare('SELECT remover, gone FROM entries WHERE id = ?').bind(id).first(), token = request.headers.get('X-Remove');
    if (!had) throw new Refusal(404, 'That testimony is not here.');
    if (!await matches(token, had.remover) && !await matches(token, set.owner)) throw new Refusal(403, 'Only the owner, or the phone that added it, can remove it.');
    // What was written goes. The empty row stays, so every phone learns that it was removed.
    if (!had.gone) await db.prepare(`UPDATE entries SET gone = 1, iv = '', data = '', ver = ${NEXT} WHERE id = ?`).bind(id).run();
    return {removed: id};
  }
  throw new Refusal(404, 'Nothing here.');
}
