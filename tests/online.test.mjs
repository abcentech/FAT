import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../online/src/worker.mjs';
import {clean} from '../src/core.mjs';
import {familyKeys, ownerToken, onlineDatabase, lockEntry, removerFor, newDeviceSecret} from '../src/online.mjs';

/** Cloudflare's D1 is SQLite, so the real SQL runs here in memory. */
function memoryD1() {
  const db = new DatabaseSync(':memory:');
  const make = (sql, args = []) => ({bind: (...a) => make(sql, a), first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({results: db.prepare(sql).all(...args)}), run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {raw: db, prepare: make, batch: async list => { for (const x of list) await x.run(); }};
}
const SITE = 'https://family.example', at = 'https://database.example';
const DB = memoryD1(), env = {DB, SITES: SITE};
const online = onlineDatabase(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: {...o.headers, Origin: SITE}, body: o.body}), env));
const [keys, stranger, owner] = await Promise.all([familyKeys('six made up words for tests', at), familyKeys('six other words for these tests', at), ownerToken('made-up owner passphrase', at)]);
const entry = (n, more = {}) => clean({id: `FAT-ADD-00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title: 'Fictional title ' + n, author: 'Fictional Person', originalText: 'Fictional words.\n  Kept.', submittedDate: '2026-12-28', category: 'Family', ...more});
const phone = newDeviceSecret(), add = async (n, k = keys) => { const x = entry(n); await online.add(k, x, await removerFor(phone, x.id)); return x; };
const refused = status => err => err.status === status;

test('before it is set up, nothing can be read or added', async () => {
  assert.equal(await online.ready(), false);
  await assert.rejects(online.news(keys), refused(503));
  await assert.rejects(add(1), refused(503));
});
test('it is set up once, and nobody can take it over', async () => {
  await assert.rejects(online.setup('short', owner), refused(400));
  await online.setup(keys.token, owner);
  assert.equal(await online.ready(), true);
  await assert.rejects(online.setup(stranger.token, stranger.token.split('').reverse().join('')), refused(409));
});
test('a relative adds a testimony and another phone reads it exactly', async () => {
  const sent = await add(1), got = await online.news(await familyKeys('six made up words for tests', at));
  assert.deepEqual(got.added, [sent]);
  await add(1).catch(err => assert.equal(err.status, 409)); // the same ID with other contents never replaces the first
  assert.equal((await online.news(keys)).added.length, 1);
});
test('other words can neither read, add nor remove', async () => {
  await assert.rejects(online.news(stranger), refused(401));
  await assert.rejects(add(2, stranger), refused(401));
  await assert.rejects(online.remove(stranger, entry(1).id, owner), refused(401));
});
test('the database holds nothing readable, and no token that opens it', async () => {
  const all = JSON.stringify([DB.raw.prepare('SELECT * FROM entries').all(), DB.raw.prepare('SELECT * FROM settings').all()]);
  for (const s of ['Fictional', 'Family', '2026-12-28"', keys.token, owner, phone, await removerFor(phone, entry(1).id)]) assert.ok(!all.includes(s), s);
  const sizes = await Promise.all([entry(3), entry(3, {originalText: 'x'.repeat(900)})].map(async x => (await lockEntry(x, keys.key)).data.length));
  assert.equal(sizes[0], sizes[1], 'the size is rounded up');
});
test('only the phone that added it, or the owner, can remove an entry', async () => {
  const a = await add(4), b = await add(5), seen = await online.news(keys);
  await assert.rejects(online.remove(keys, a.id, await removerFor(newDeviceSecret(), a.id)), refused(403));
  await assert.rejects(online.remove(keys, a.id, keys.token), refused(403));
  await online.remove(keys, a.id, await removerFor(phone, a.id));
  await online.remove(keys, b.id, owner);
  const news = await online.news(keys, seen.last);
  assert.deepEqual([news.added.length, news.gone.sort()], [0, [a.id, b.id]]);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM entries WHERE gone = 1 AND data = '' AND iv = ''").get().n, 2);
  await assert.rejects(add(4), refused(409), 'a removed entry does not come back');
});
test('malformed and oversized entries are refused', async () => {
  const x = await lockEntry(entry(6), keys.key), remover = await removerFor(phone, entry(6).id);
  const send = body => worker.fetch(new Request(at + '/entries', {method: 'POST', headers: {Authorization: 'Bearer ' + keys.token}, body: typeof body === 'string' ? body : JSON.stringify({...x, remover, ...body})}), env).then(r => r.status);
  assert.deepEqual(await Promise.all([send({id: 'FAT-2026-004'}), send({iv: 'x'}), send({data: '<b>'}), send({remover: ''}), send('nope'), send({data: 'A'.repeat(90004)}), send({data: 'A'.repeat(200000)})]), [400, 400, 400, 400, 400, 413, 413]);
});
test('an entry made with the right token but not the right key is left out', async () => {
  const x = entry(7), bad = await lockEntry(x, stranger.key), before = (await online.news(keys)).added.length;
  await worker.fetch(new Request(at + '/entries', {method: 'POST', headers: {Authorization: 'Bearer ' + keys.token}, body: JSON.stringify({...bad, remover: await removerFor(phone, x.id)})}), env);
  assert.equal((await online.news(keys)).added.length, before);
});
test('long lists come in pages, and a flood stops for the day', async () => {
  const slow = []; for (let n = 100; n < 300; n++) slow.push(await add(n).then(() => 0, err => err.status));
  assert.ok(slow.includes(0) && slow.at(-1) === 429);
  const all = await online.news(keys);
  assert.equal(new Set(all.added.map(x => x.id)).size, all.added.length);
  assert.ok(all.added.length > 100);
});
test('only the family site may call it from a browser', async () => {
  const from = Origin => worker.fetch(new Request(at + '/', {headers: {Origin}}), env).then(r => r.headers.get('Access-Control-Allow-Origin'));
  assert.deepEqual([await from(SITE), await from('https://elsewhere.example')], [SITE, null]);
});
