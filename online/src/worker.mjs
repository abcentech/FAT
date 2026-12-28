/**
 * The family's own service. It runs on the owner's Cloudflare account, with a D1 database beside it.
 *
 * People sign in with an emailed code. Only invited emails get one. A member reads everything, and adds or changes only
 * their own testimonies and those of their children. An admin sees and changes everything, and decides who is invited.
 * Every change keeps the version before it.
 *
 * Settings, both kept as secrets in Cloudflare:  ADMIN_EMAIL  the first admin
 *                                                DESCOPE_PROJECT_ID  the service that emails and checks the codes
 */
import {clean, cleanPeople, namesFor} from './core.mjs';

const DAY = 864e5, LIMITS = {body: 1500000, photo: 160000, photos: 12, records: 20000, perDay: 150, page: 200, batch: 40, asks: 5, tries: 6, session: 30 * DAY};
const TABLES = [
  'CREATE TABLE IF NOT EXISTS members (email TEXT PRIMARY KEY, person TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, seen TEXT NOT NULL DEFAULT \'\')',
  'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS attempts (email TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS family (id INTEGER PRIMARY KEY CHECK (id = 1), people TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, ver INTEGER NOT NULL, author TEXT NOT NULL, data TEXT NOT NULL, by_email TEXT NOT NULL, at TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS versions (id TEXT NOT NULL, ver INTEGER NOT NULL, data TEXT NOT NULL, by_email TEXT NOT NULL, at TEXT NOT NULL, gone INTEGER NOT NULL, PRIMARY KEY (id, ver))',
  'CREATE TABLE IF NOT EXISTS photos (name TEXT PRIMARY KEY, ver INTEGER NOT NULL, data TEXT NOT NULL, by_email TEXT NOT NULL, at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS locked (id TEXT NOT NULL, part INTEGER NOT NULL, parts INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (id, part))',
  'CREATE INDEX IF NOT EXISTS records_ver ON records (ver)',
  'CREATE INDEX IF NOT EXISTS attempts_email ON attempts (email, kind, at)',
];
const NEXT = '(SELECT COALESCE(MAX(ver), 0) + 1 FROM records)';
const TOKEN = /^[A-Za-z0-9_-]{43}$/, NEW_ID = /^FAT-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const tidyEmail = s => { const e = String(s || '').trim().toLowerCase(); return e.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(e) ? e : ''; };

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const refuse = (status, message) => { throw new Refusal(status, message); };

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '', allowed = (env.SITES || '').split(' ').includes(origin);
    const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin', ...(allowed && {'Access-Control-Allow-Origin': origin})};
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {...headers, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400'}});
    const reply = (value, status = 200) => new Response(typeof value === 'string' ? value : JSON.stringify(value), {status, headers});
    const run = () => answer(request, env);
    try {
      try { return reply(await run()); }
      catch (err) { // The very first call finds no tables, so it makes them and goes on.
        if (!/no such table/i.test(`${err?.message} ${err?.cause?.message}`)) throw err;
        await env.DB.batch(TABLES.map(sql => env.DB.prepare(sql)));
        return reply(await run());
      }
    } catch (err) {
      if (err instanceof Refusal) return reply({error: err.message}, err.status);
      console.error(err?.message);
      return reply({error: 'The family service had a problem. Try again.'}, 500);
    }
  },
};

const bodies = new WeakMap();
async function body(request) {
  if (!bodies.has(request)) {
    const text = await request.text();
    if (text.length > LIMITS.body) refuse(413, 'That is too big to send at once.');
    let value; try { value = JSON.parse(text); } catch { /* refused below */ }
    if (!value || typeof value !== 'object') refuse(400, 'Not understood.');
    bodies.set(request, value);
  }
  return bodies.get(request);
}

// ---------- signing in ----------

/** The code service. Its answer counts only when it names the same email. */
async function codes(env, path, value) {
  const project = env.DESCOPE_PROJECT_ID.trim(), region = project.slice(1, -27), main = 'https://api.descope.com';
  let answer = {ok: false, status: 0, value: {}};
  // The project ID names its region, and US projects can also answer at the main address. An answer without the code
  // service's own error number means that nothing of theirs is there, so only then is the next address tried.
  for (const host of env.CODES_URL ? [env.CODES_URL] : [...(region ? [`https://api.${region}.descope.com`] : []), main]) {
    const response = await fetch(`${host}/v1/auth/otp/${path}/email`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + project}, body: JSON.stringify(value)}).catch(() => null);
    answer = {ok: !!response?.ok, status: response?.status || 0, value: await response?.json().catch(() => null) || {}};
    if (answer.ok || answer.value.errorCode) break;
  }
  return answer;
}
/** Says which refusal it was, in the code service's own short number. Never its text, which could name an email. */
const why = ({status, value}) => [status, String(value.errorCode || '').match(/^[A-Z]\d{1,9}$/)?.[0]].filter(Boolean).join(' ');
async function memberFor(db, env, email) {
  const row = await db.prepare('SELECT email, person, admin, seen FROM members WHERE email = ?').bind(email).first();
  if (email === tidyEmail(env.ADMIN_EMAIL)) return {email, person: row?.person || '', admin: true, owner: true, saved: !!row};
  return row ? {email, person: row.person, admin: !!row.admin, saved: true} : null;
}
/** Counts and adds in one step, so many requests at the same moment can't slip past the limit. */
async function attempts(db, email, kind, most, minutes, message) {
  const now = Date.now();
  const [done] = await db.batch([
    db.prepare('INSERT INTO attempts (email, kind, at) SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM attempts WHERE email = ? AND kind = ? AND at > ?) < ?').bind(email, kind, now, email, kind, now - minutes * 60000, most),
    db.prepare('DELETE FROM attempts WHERE at < ?').bind(now - DAY)]);
  if (!done.meta.changes) refuse(429, message);
}
async function signedIn(request, db, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const row = TOKEN.test(token) && await db.prepare('SELECT email FROM sessions WHERE hash = ? AND until > ?').bind(await hash(token), Date.now()).first();
  const me = row && await memberFor(db, env, row.email);
  return me || refuse(401, 'Please sign in again.');
}
const peopleOf = async db => cleanPeople(JSON.parse((await db.prepare('SELECT people FROM family WHERE id = 1').first())?.people || '[]'));
const describe = (me, people) => ({email: me.email, person: me.person, admin: me.admin, mine: namesFor(me.person, people).map(p => p.name), people});
const allowedNames = (me, people) => new Set(namesFor(me.person, people).flatMap(p => [p.name, ...p.aka]));

// ---------- every request ----------

async function answer(request, env) {
  const db = env.DB, url = new URL(request.url), path = url.pathname, route = `${request.method} ${path}`;
  const ready = !!(tidyEmail(env.ADMIN_EMAIL) && /^P[A-Za-z0-9]{20,40}$/.test((env.DESCOPE_PROJECT_ID || '').trim()));
  if (route === 'GET /') return {ready, admin: !!tidyEmail(env.ADMIN_EMAIL), codes: !!env.DESCOPE_PROJECT_ID};
  if (!ready) refuse(503, 'Signing in is not set up yet.');

  if (route === 'POST /code') {
    const email = tidyEmail((await body(request)).email) || refuse(400, 'Check the email address.');
    // An uninvited email gets the same answers, so the page does not say who is on the list.
    await attempts(db, email, 'sent', LIMITS.asks, 30, 'Several codes were asked for already. Use the newest one, or wait half an hour.');
    if (await memberFor(db, env, email)) {
      const sent = await codes(env, 'signup-in', {loginId: email});
      if (!sent.ok) {
        // No email went out, so this doesn't use up one of their codes.
        await db.prepare("DELETE FROM attempts WHERE rowid = (SELECT MAX(rowid) FROM attempts WHERE email = ? AND kind = 'sent')").bind(email).run();
        refuse(502, `The code could not be sent. Try again in a few minutes. (${why(sent)})`);
      }
    }
    return {sent: true};
  }
  if (route === 'POST /session') {
    const given = await body(request), email = tidyEmail(given.email), code = String(given.code || '').replace(/\D/g, ''), wrong = 'That code didn’t work. Use the newest one, or ask for another.';
    if (!email || code.length < 4 || code.length > 10) refuse(401, wrong);
    await attempts(db, email, 'try', LIMITS.tries, 15, 'Too many tries. Wait 15 minutes, then ask for a new code.');
    const me = await memberFor(db, env, email) || refuse(401, wrong);
    const {ok, value} = await codes(env, 'verify', {loginId: email, code});
    if (!ok || ![value.user?.email, ...(value.user?.loginIds || [])].some(x => tidyEmail(x) === email)) refuse(401, wrong);
    const token = newToken(), now = new Date();
    await db.batch([
      db.prepare('INSERT INTO sessions (hash, email, until) VALUES (?, ?, ?)').bind(await hash(token), email, +now + LIMITS.session),
      db.prepare('DELETE FROM sessions WHERE until < ?').bind(+now), db.prepare('DELETE FROM attempts WHERE email = ?').bind(email),
      me.saved ? db.prepare('UPDATE members SET seen = ? WHERE email = ?').bind(now.toISOString(), email)
        : db.prepare('INSERT INTO members (email, person, admin, at, seen) VALUES (?, \'\', 1, ?, ?)').bind(email, now.toISOString(), now.toISOString()),
    ]);
    return {token, me: describe(me, await peopleOf(db))};
  }

  // The copy for the six family words. An admin's own browser locked it, so nobody can read it here without the words.
  if (route === 'GET /locked') {
    const id = url.searchParams.get('id'), part = parseInt(url.searchParams.get('part'), 10) || 0;
    if (id) return {data: (await db.prepare('SELECT data FROM locked WHERE id = ? AND part = ?').bind(id, part).first())?.data ?? refuse(404, 'That copy was replaced. Try again.')};
    return await db.prepare('SELECT id, parts FROM locked GROUP BY id HAVING COUNT(*) = parts ORDER BY MAX(at) DESC LIMIT 1').first() || {id: '', parts: 0};
  }

  const me = await signedIn(request, db, env);
  if (route === 'DELETE /session') { await db.prepare('DELETE FROM sessions WHERE hash = ?').bind(await hash(request.headers.get('Authorization').replace(/^Bearer /, ''))).run(); return {signedOut: true}; }
  if (route === 'GET /me') return describe(me, await peopleOf(db));

  if (route === 'GET /records') {
    const after = Math.max(0, parseInt(url.searchParams.get('after'), 10) || 0);
    const {results} = await db.prepare('SELECT id, ver, data, gone FROM records WHERE ver > ? ORDER BY ver LIMIT ?').bind(after, LIMITS.page).all();
    // The stored text is already JSON, so it is passed on as it is.
    return `{"rows":[${results.map(r => `{"id":${JSON.stringify(r.id)},"ver":${r.ver},"record":${r.gone ? 'null' : r.data}}`).join(',')}],"more":${results.length === LIMITS.page}}`;
  }

  if (route === 'GET /photos') {
    const after = Math.max(0, parseInt(url.searchParams.get('after'), 10) || 0);
    const {results} = await db.prepare('SELECT name, ver, data FROM photos WHERE ver > ? ORDER BY ver LIMIT ?').bind(after, LIMITS.photos).all();
    return {rows: results, more: results.length === LIMITS.photos};
  }

  const [, id, part] = path.match(/^\/records\/([^/]{1,200})(?:\/(history|restore))?$/) || [];
  if (id) return record(request, db, me, decodeURIComponent(id), part, url);
  if (path.startsWith('/admin/')) { if (!me.admin) refuse(403, 'Only an admin can do that.'); return admin(request, db, env, route, url, me); }
  refuse(404, 'Nothing here.');
}

// ---------- testimonies ----------

const keepOld = (db, id, ver) => db.prepare('INSERT OR IGNORE INTO versions (id, ver, data, by_email, at, gone) SELECT id, ver, data, by_email, at, gone FROM records WHERE id = ? AND ver = ?').bind(id, ver);

async function record(request, db, me, id, part, url) {
  const had = await db.prepare('SELECT ver, author, data, gone FROM records WHERE id = ?').bind(id).first();
  const people = me.admin ? [] : await peopleOf(db), mayChange = author => me.admin || allowedNames(me, people).has(author);
  const now = new Date().toISOString();
  if (had && !mayChange(had.author)) refuse(403, 'You can change only your own testimonies and your children’s.');
  const put = async (value, base) => {
    const [, done] = await db.batch([keepOld(db, id, base), db.prepare(`UPDATE records SET ver = ${NEXT}, author = ?, data = ?, by_email = ?, at = ?, gone = 0 WHERE id = ? AND ver = ?`).bind(value.author, JSON.stringify(value), me.email, now, id, base)]);
    if (!done.meta.changes) refuse(409, 'This testimony was changed on another phone. Open it again, then make your change.');
  };

  if (request.method === 'PUT' && !part) {
    const given = await body(request); let value;
    try { value = clean(given.record); } catch (err) { refuse(400, err.message); }
    if (value.id !== id) refuse(400, 'Not understood.');
    if (JSON.stringify(value).length > 200000) refuse(413, 'That testimony is too long.');
    if (!mayChange(value.author)) refuse(403, 'You can add testimonies only for yourself and your children.');
    if (had) {
      if (had.gone) refuse(409, 'This testimony was removed.');
      // The same words sent again, after a lost answer, are already saved.
      if (had.data === JSON.stringify(value)) return {saved: id};
      if (value.author !== had.author && !me.admin) refuse(403, 'Only an admin can change who a testimony belongs to.');
      await put(value, given.base); return {saved: id};
    }
    if (!NEW_ID.test(id)) refuse(400, 'Not understood.');
    const count = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(at > ? AND by_email = ?), 0) AS today FROM records').bind(new Date(Date.now() - DAY).toISOString(), me.email).first();
    if (count.n >= LIMITS.records) refuse(507, 'The family database is full.');
    if (count.today >= LIMITS.perDay && !me.admin) refuse(429, 'You have added many today. Try again tomorrow.');
    await db.prepare(`INSERT OR IGNORE INTO records (id, ver, author, data, by_email, at) VALUES (?, ${NEXT}, ?, ?, ?, ?)`).bind(id, value.author, JSON.stringify(value), me.email, now).run();
    return {saved: id};
  }
  if (!had) refuse(404, 'That testimony is not here.');
  if (request.method === 'DELETE' && !part) {
    const base = Number(url.searchParams.get('base'));
    if (had.gone) return {removed: id};
    const [, done] = await db.batch([keepOld(db, id, base), db.prepare(`UPDATE records SET ver = ${NEXT}, gone = 1, by_email = ?, at = ? WHERE id = ? AND ver = ?`).bind(me.email, now, id, base)]);
    if (!done.meta.changes) refuse(409, 'This testimony was changed on another phone. Open it again first.');
    return {removed: id};
  }
  if (request.method === 'GET' && part === 'history') {
    const {results} = await db.prepare('SELECT ver, data, by_email, at, gone FROM versions WHERE id = ? ORDER BY ver DESC LIMIT 50').bind(id).all();
    return {versions: results.map(v => ({ver: v.ver, at: v.at, by: me.admin ? v.by_email : '', record: JSON.parse(v.data)}))};
  }
  if (request.method === 'POST' && part === 'restore') {
    const {ver} = await body(request);
    const old = ver === undefined ? had : await db.prepare('SELECT data FROM versions WHERE id = ? AND ver = ?').bind(id, ver).first() || refuse(404, 'That version is not here.');
    if (had.gone && !me.admin) refuse(403, 'Only an admin can bring back a removed testimony.');
    const value = JSON.parse(old.data);
    if (!mayChange(value.author)) refuse(403, 'You can change only your own testimonies and your children’s.');
    await put(value, had.ver); return {saved: id};
  }
  refuse(405, 'Not understood.');
}

// ---------- the admin page ----------

async function admin(request, db, env, route, url, me) {
  if (route === 'GET /admin/members') {
    const {results} = await db.prepare('SELECT email, person, admin, seen FROM members ORDER BY person, email').all(), owner = tidyEmail(env.ADMIN_EMAIL);
    return {members: results.map(m => ({...m, admin: !!m.admin || m.email === owner, owner: m.email === owner}))};
  }
  if (route === 'PUT /admin/members') {
    const given = await body(request), email = tidyEmail(given.email) || refuse(400, 'Check the email address.'), people = await peopleOf(db), person = String(given.person || '');
    if (person && !people.some(p => p.name === person)) refuse(400, 'Pick a person from the family list.');
    if (!person && !given.admin) refuse(400, 'Pick who this email belongs to.');
    await db.prepare('INSERT INTO members (email, person, admin, at) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO UPDATE SET person = excluded.person, admin = excluded.admin').bind(email, person, given.admin ? 1 : 0, new Date().toISOString()).run();
    return {saved: email};
  }
  if (route === 'DELETE /admin/members') {
    const email = tidyEmail(url.searchParams.get('email'));
    if (email === tidyEmail(env.ADMIN_EMAIL)) refuse(403, 'The owner’s email can’t be removed here.');
    if (email === me.email) refuse(403, 'Another admin has to remove your email.');
    await db.batch([db.prepare('DELETE FROM sessions WHERE email = ?').bind(email), db.prepare('DELETE FROM members WHERE email = ?').bind(email)]);
    return {removed: email};
  }
  if (route === 'PUT /admin/person') {
    const given = await body(request), [one] = cleanPeople([given]);
    if (!one || !one.group) refuse(400, 'Give a name and a home.');
    // Someone already on the list keeps their other spellings, and only their home or being a child changes.
    await changePeople(db, all => all.some(p => p.name === one.name) ? all.map(p => p.name === one.name ? {...p, group: one.group, child: one.child} : p) : [...all, one]);
    if (one.child) await dropMembers(db, one.name);
    return {saved: one.name};
  }
  if (route === 'PUT /admin/photo') {
    // A small square JPEG that the page made. An empty one takes the picture off.
    const given = await body(request), name = String(given.name || ''), data = String(given.photo || '');
    if (!(await peopleOf(db)).some(p => p.name === name)) refuse(404, 'That person is not on the list.');
    if (data.length > LIMITS.photo) refuse(413, 'That picture is too big.');
    if (data && !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data)) refuse(400, 'That is not a picture this page can use.');
    await setPhoto(db, name, data, me.email);
    return {saved: name};
  }
  if (route === 'PUT /admin/locked') {
    const {id, part, parts, data} = await body(request);
    if (!/^[0-9a-f]{32}$/.test(id) || !Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || part >= parts || parts > 16 || typeof data !== 'string' || !/^[A-Za-z0-9+/=":,{} -]+$/.test(data) || (part === 0 && !data.startsWith('{"format":"FAT-Family-v1"'))) refuse(400, 'Not understood.');
    await db.prepare('INSERT OR REPLACE INTO locked (id, part, parts, data, at) VALUES (?, ?, ?, ?, ?)').bind(id, part, parts, data, Date.now()).run();
    const {n} = await db.prepare('SELECT COUNT(*) AS n FROM locked WHERE id = ?').bind(id).first();
    // Only a whole new copy takes the place of the one before it.
    if (n === parts) await db.prepare('DELETE FROM locked WHERE id != ?').bind(id).run();
    return {whole: n === parts};
  }
  if (route === 'PUT /admin/homes') {
    // Only the order changes. A home the list doesn't name keeps its place after the ones it does.
    const given = await body(request), homes = Array.isArray(given.homes) ? given.homes.slice(0, 200).map(String) : [];
    if (!homes.length) refuse(400, 'Not understood.');
    await changePeople(db, all => { const rank = p => { const i = homes.indexOf(p.group); return i < 0 ? homes.length : i; }; return all.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]); });
    return {saved: homes.length};
  }
  if (route === 'DELETE /admin/person') {
    const name = url.searchParams.get('name') || '', had = (await peopleOf(db)).find(p => p.name === name) || refuse(404, 'That person is not on the list.');
    for (const n of [had.name, ...had.aka]) if (await db.prepare('SELECT id FROM records WHERE author = ? AND gone = 0').bind(n).first()) refuse(409, 'This person has testimonies, so they stay on the list.');
    await changePeople(db, all => all.filter(p => p.name !== name)); await dropMembers(db, name);
    if (await db.prepare('SELECT name FROM photos WHERE name = ?').bind(name).first()) await setPhoto(db, name, '', me.email);
    return {removed: name};
  }
  if (route === 'POST /admin/import') {
    const given = await body(request), now = new Date().toISOString();
    if (!Array.isArray(given.records) || given.records.length > LIMITS.batch) refuse(400, 'Not understood.');
    let records; try { records = given.records.map(clean); } catch (err) { refuse(400, err.message); }
    const people = cleanPeople(given.people);
    // The same goes for people: the file only adds the ones who are missing.
    if (people.length) await changePeople(db, all => [...all, ...people.filter(p => !all.some(q => q.name === p.name))]);
    if (!records.length) return {added: 0, here: 0};
    // What is on the site already is never replaced by an import.
    const done = await db.batch(records.map(r => db.prepare(`INSERT OR IGNORE INTO records (id, ver, author, data, by_email, at) VALUES (?, ${NEXT}, ?, ?, ?, ?)`).bind(r.id, r.author, JSON.stringify(r), me.email, now)));
    const added = done.reduce((n, x) => n + (x.meta.changes ? 1 : 0), 0);
    return {added, here: records.length - added};
  }
  if (route === 'GET /admin/removed') {
    const {results} = await db.prepare('SELECT id, data, by_email, at FROM records WHERE gone = 1 ORDER BY at DESC LIMIT 200').all();
    return {removed: results.map(r => { const x = JSON.parse(r.data); return {id: r.id, title: x.title, author: x.author, by: r.by_email, at: r.at}; })};
  }
  refuse(404, 'Nothing here.');
}
const setPhoto = (db, name, data, email) => db.prepare('INSERT INTO photos (name, ver, data, by_email, at) VALUES (?, (SELECT COALESCE(MAX(ver), 0) + 1 FROM photos), ?, ?, ?) ON CONFLICT (name) DO UPDATE SET ver = excluded.ver, data = excluded.data, by_email = excluded.by_email, at = excluded.at').bind(name, data, email, new Date().toISOString()).run();
/** Changes the family list from its newest state, even when two admins change it at the same moment. */
async function changePeople(db, change) {
  await db.prepare("INSERT OR IGNORE INTO family (id, people) VALUES (1, '[]')").run();
  for (let i = 0; i < 5; i++) {
    const {people} = await db.prepare('SELECT people FROM family WHERE id = 1').first();
    const next = JSON.stringify(cleanPeople(change(cleanPeople(JSON.parse(people)))));
    if (next === people || (await db.prepare('UPDATE family SET people = ? WHERE id = 1 AND people = ?').bind(next, people).run()).meta.changes) return;
  }
  refuse(409, 'Someone else is changing the list. Try again.');
}
/** An email stops working when its person leaves the list or becomes a child, unless it is an admin's. */
const dropMembers = (db, name) => db.batch([
  db.prepare('DELETE FROM sessions WHERE email IN (SELECT email FROM members WHERE person = ? AND admin = 0)').bind(name),
  db.prepare('DELETE FROM members WHERE person = ? AND admin = 0').bind(name)]);
