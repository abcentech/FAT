import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker, {tidyEmail} from '../online/src/worker.mjs';
import {clean, cleanPeople} from '../src/core.mjs';
import {accountService} from '../src/account.mjs';

/** Cloudflare's D1 is SQLite, so the real SQL runs here in memory. */
function memoryD1() {
  const db = new DatabaseSync(':memory:'); let line = Promise.resolve(); // batches run one after another, as in D1
  const make = (sql, args = []) => ({bind: (...a) => make(sql, a), first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({results: db.prepare(sql).all(...args)}), run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  return {raw: db, prepare: make, batch: list => line = line.catch(() => {}).then(async () => { db.exec('BEGIN'); try { const out = []; for (const x of list) out.push(await x.run()); db.exec('COMMIT'); return out; } catch (err) { db.exec('ROLLBACK'); throw err; } })};
}
// A stand-in for the code service: it remembers the code it "sent" to each email.
const sent = new Map(), asked = [];
globalThis.fetch = async (url, o) => {
  const {loginId, code} = JSON.parse(o.body); asked.push(url);
  assert.equal(o.headers.Authorization, 'Bearer P2abcdefghijklmnopqrstuvwxyz');
  if (url.endsWith('/signup-in/email')) { sent.set(loginId, String(100000 + sent.size)); return Response.json({maskedEmail: 'x'}); }
  return sent.get(loginId) === code ? Response.json({sessionJwt: 'x', user: {loginIds: [loginId], email: loginId}}) : Response.json({errorCode: 'E061102'}, {status: 401});
};
const SITE = 'https://family.example', at = 'https://service.example', OWNER = 'owner@example.com';
const DB = memoryD1(), env = {DB, SITES: SITE, ADMIN_EMAIL: ' Owner@Example.com ', DESCOPE_PROJECT_ID: 'P2abcdefghijklmnopqrstuvwxyz'};
const service = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: {...o.headers, Origin: SITE}, body: o.body}), env));
const signIn = async email => { await service.askCode(email); const {token, me} = await service.signIn(email, sent.get(email)); return Object.assign(service.with(token), {token, me0: me}); };
const people = cleanPeople([
  {name: 'Ada Sample', group: 'Ada and Ben', aka: ['Ada Old']}, {name: 'Ben Sample', group: 'Ada and Ben'}, {name: 'Cy Sample', group: 'Ada and Ben', child: true},
  {name: 'Dee Sample', group: 'Dee and Eli'}, {name: 'Fay Sample', group: 'Dee and Eli', child: true}]);
const id = n => `FAT-00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rec = (n, author, more = {}) => clean({id: id(n), title: 'Fictional ' + n, author, originalText: 'Fictional words.\n  Kept.', submittedDate: '2026-12-28', category: 'Family', ...more});
const refused = status => err => err.status === status;
let owner, ada;

test('nobody can sign in until the owner has set it up', async () => {
  const bare = accountService(at, (url, o) => worker.fetch(new Request(url, o), {DB: memoryD1(), SITES: SITE}));
  await assert.rejects(bare.askCode(OWNER), refused(503));
});
test('emails are tidied, and odd ones refused', () => {
  assert.equal(tidyEmail('  Some.One@Example.COM '), 'some.one@example.com');
  for (const bad of ['', 'x', 'a@b', 'a b@example.com', 'a@example.com,b@example.com', '<a@example.com>', null, {}]) assert.equal(tidyEmail(bad), '');
});
test('the owner signs in with a code and brings in the testimonies', async () => {
  owner = await signIn(OWNER);
  assert.equal(owner.me0.admin, true);
  const many = [...Array.from({length: 95}, (_, i) => rec(1000 + i, 'Dee Sample')), rec(1, 'Ada Old'), rec(2, 'Cy Sample'), rec(3, 'Ben Sample'), clean({...rec(4, 'Ada Sample'), id: 'FAT-2010-001'})];
  assert.deepEqual(await owner.importAll(many, people), {added: 99, here: 0});
  assert.deepEqual(await owner.importAll([clean({...rec(1, 'Ada Old'), originalText: 'Other words'})], []), {added: 0, here: 1});
  const all = await owner.news();
  assert.equal(all.changed.length, 99);
  assert.deepEqual(all.changed.find(x => x.record.id === id(1)).record, rec(1, 'Ada Old'), 'an import never replaces what is there');
});
test('an email that is not invited gets no code, and nothing says so', async () => {
  const before = asked.length;
  assert.deepEqual(await service.askCode('stranger@example.com'), {sent: true});
  assert.equal(asked.length, before);
  await assert.rejects(service.signIn('stranger@example.com', '100000'), refused(401));
});
test('a parent sees everything, and gets only their own and their children’s names to write for', async () => {
  await owner.invite('ada@example.com', 'Ada Sample', false);
  ada = await signIn('ADA@example.com'.toLowerCase());
  assert.deepEqual([ada.me0.admin, ada.me0.person, ada.me0.mine], [false, 'Ada Sample', ['Ada Sample', 'Cy Sample']]);
  assert.equal((await ada.news()).changed.length, 99);
});
test('a parent adds and changes their own and their children’s, and nobody else’s', async () => {
  await ada.save(rec(10, 'Ada Sample')); await ada.save(rec(11, 'Cy Sample'));
  const now = new Map((await ada.news()).changed.map(x => [x.record.id, x]));
  const old = now.get(id(1));
  await ada.save(clean({...old.record, originalText: 'My better words'}), old.ver); // written under an earlier spelling of the same name
  for (const n of [3, 1000]) { const x = now.get(id(n)); await assert.rejects(ada.save(clean({...x.record, title: 'Changed'}), x.ver), refused(403)); await assert.rejects(ada.remove(id(n), x.ver), refused(403)); await assert.rejects(ada.history(id(n)), refused(403)); }
  await assert.rejects(ada.save(rec(12, 'Ben Sample')), refused(403));
  await assert.rejects(ada.save(rec(12, 'Someone New')), refused(403));
  const mine = now.get(id(10)); await assert.rejects(ada.save(clean({...mine.record, author: 'Dee Sample'}), mine.ver), refused(403));
  await assert.rejects(ada.save(clean({...mine.record, author: 'Cy Sample'}), mine.ver), refused(403), 'a testimony stays with its person');
});
test('the version before a change is kept and can come back', async () => {
  const [v] = await ada.history(id(1));
  assert.equal(v.record.originalText, 'Fictional words.\n  Kept.');
  assert.equal(v.by, '', 'members are not shown emails');
  assert.equal((await owner.history(id(1)))[0].by, OWNER);
  await ada.restore(id(1), v.ver);
  assert.equal((await ada.news()).changed.find(x => x.record.id === id(1)).record.originalText, 'Fictional words.\n  Kept.');
  assert.equal((await ada.history(id(1))).length, 2);
});
test('two phones never overwrite each other', async () => {
  const x = (await ada.news()).changed.find(r => r.record.id === id(10));
  await ada.save(clean({...x.record, title: 'First phone'}), x.ver);
  await assert.rejects(ada.save(clean({...x.record, title: 'Second phone'}), x.ver), refused(409));
  await ada.save(clean({...x.record, title: 'First phone'}), x.ver); // a repeat after a lost answer
});
test('a removed testimony leaves every phone, and only an admin brings it back', async () => {
  const x = (await ada.news()).changed.find(r => r.record.id === id(11)), last = (await ada.news()).last;
  await ada.remove(id(11), x.ver);
  assert.deepEqual((await owner.news(last)).gone, [id(11)]);
  await assert.rejects(ada.restore(id(11)), refused(403));
  assert.deepEqual((await owner.removed()).map(r => [r.title, r.by]), [['Fictional 11', 'ada@example.com']]);
  await owner.restore(id(11));
  assert.equal((await ada.news()).changed.find(r => r.record.id === id(11)).record.author, 'Cy Sample');
});
test('the admin page is closed to members', async () => {
  for (const f of [() => ada.members(), () => ada.invite('x@example.com', 'Ada Sample', true), () => ada.uninvite(OWNER), () => ada.savePerson({name: 'Ada Sample', group: 'x'}), () => ada.removePerson('Cy Sample'), () => ada.importAll([], people), () => ada.removed()]) await assert.rejects(f(), refused(403));
});
test('taking an email off the list signs it out at once, and the owner can’t be locked out', async () => {
  await owner.invite('dee@example.com', 'Dee Sample', true);
  const dee = await signIn('dee@example.com'); assert.equal(dee.me0.admin, true);
  await assert.rejects(dee.uninvite(OWNER), refused(403)); await assert.rejects(dee.uninvite('dee@example.com'), refused(403));
  await owner.uninvite('dee@example.com');
  await assert.rejects(dee.news(), refused(401));
  await assert.rejects(owner.invite('dee@example.com', 'Nobody Known', false), refused(400));
  assert.deepEqual((await owner.members()).map(m => [m.email, m.admin]), [[OWNER, true], ['ada@example.com', false]]);
});
test('codes and tries are limited, and signing out ends the session', async () => {
  await owner.invite('ben@example.com', 'Ben Sample', false);
  for (let i = 0; i < 5; i++) await service.askCode('ben@example.com');
  await assert.rejects(service.askCode('ben@example.com'), refused(429));
  for (let i = 0; i < 6; i++) await assert.rejects(service.signIn('ben@example.com', '000000'), refused(401));
  await assert.rejects(service.signIn('ben@example.com', sent.get('ben@example.com')), refused(429));
  const again = await signIn('ada@example.com'); await again.signOut(); await assert.rejects(again.me(), refused(401));
  await ada.me();
  for (const token of ['', 'x', ada.token.slice(1) + 'A']) await assert.rejects(service.with(token).news(), refused(401));
});
test('sessions and tokens are never stored as they are', () => {
  const all = JSON.stringify(DB.raw.prepare('SELECT * FROM sessions').all());
  assert.ok(!all.includes(ada.token) && !all.includes(owner.token));
});
test('only the family site may call it from a browser', async () => {
  const from = Origin => worker.fetch(new Request(at + '/', {headers: {Origin}}), env).then(r => r.headers.get('Access-Control-Allow-Origin'));
  assert.deepEqual([await from(SITE), await from('https://elsewhere.example')], [SITE, null]);
});
test('the service checks records by the same rules as the site', () => assert.equal(readFileSync('online/src/core.mjs', 'utf8'), readFileSync('src/core.mjs', 'utf8')));

test('many guesses at the same moment still meet the limit', async () => {
  const db = memoryD1(), svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db}));
  await svc.askCode(OWNER); const before = asked.length;
  const all = await Promise.allSettled(Array.from({length: 60}, (_, i) => svc.signIn(OWNER, String(200000 + i))));
  assert.equal(asked.length - before, 6); assert.equal(all.filter(x => x.reason?.status === 429).length, 54);
  for (let i = 0; i < 5; i++) await svc.askCode('nobody@example.com');
  await assert.rejects(svc.askCode('nobody@example.com'), refused(429)); // the same as for someone on the list
});

test('the family list only grows from an import, and one person changes at a time', async () => {
  const db = memoryD1(), svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db}));
  await svc.askCode(OWNER); const {token} = await svc.signIn(OWNER, sent.get(OWNER)), boss = svc.with(token), list = async () => (await boss.me()).people;
  await boss.importAll([rec(1, 'Cy Sample')], people);
  await Promise.all([boss.savePerson({name: 'Zoe Sample', group: 'Ada and Ben', child: true}), boss.savePerson({name: 'Yan Sample', group: 'Ada and Ben', child: true})]);
  await boss.importAll([], people.map(p => ({...p, child: false, group: 'Old'})));
  assert.deepEqual((await list()).map(p => p.name).sort(), [...people.map(p => p.name), 'Yan Sample', 'Zoe Sample'].sort());
  assert.equal((await list()).find(p => p.name === 'Cy Sample').child, true);
  await boss.invite('eve@example.com', 'Ada Sample', false); await svc.askCode('eve@example.com');
  const eve = svc.with((await svc.signIn('eve@example.com', sent.get('eve@example.com'))).token);
  assert.deepEqual((await eve.me()).mine.sort(), ['Ada Sample', 'Cy Sample', 'Yan Sample', 'Zoe Sample']);
  await boss.savePerson({name: 'Zoe Sample', group: 'Dee and Eli', child: true}); assert.ok(!(await eve.me()).mine.includes('Zoe Sample'));
  await boss.savePerson({name: 'Ada Sample', group: 'Ada and Ben', child: false}); assert.deepEqual((await list()).find(p => p.name === 'Ada Sample').aka, ['Ada Old']);
  await assert.rejects(boss.removePerson('Cy Sample'), refused(409)); await boss.removePerson('Zoe Sample'); assert.ok(!(await list()).some(p => p.name === 'Zoe Sample'));
  await boss.savePerson({name: 'Ada Sample', group: 'Ada and Ben', child: true}); await assert.rejects(eve.me(), refused(401));
});

test('an admin sets the order of the homes, and only an admin can', async () => {
  const db = memoryD1(), svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db}));
  await svc.askCode(OWNER); const {token} = await svc.signIn(OWNER, sent.get(OWNER)), boss = svc.with(token), homes = async who => [...new Set((await who.me()).people.map(p => p.group))];
  await boss.importAll([], people); await boss.savePerson({name: 'Yan Sample', group: 'Yan and Zed', child: false}); await boss.savePerson({name: 'Wes Sample', group: 'Wes and Val', child: false});
  const before = await homes(boss), all = (await boss.me()).people, next = [...before].reverse();
  await boss.orderHomes(next); assert.deepEqual(await homes(boss), next);
  assert.deepEqual((await boss.me()).people.map(p => JSON.stringify(p)).sort(), all.map(p => JSON.stringify(p)).sort());
  await boss.orderHomes([before[1]]); assert.equal((await homes(boss))[0], before[1]); assert.equal((await boss.me()).people.length, all.length);
  await assert.rejects(boss.orderHomes([]), refused(400));
  await boss.invite('eve@example.com', 'Ada Sample', false); await svc.askCode('eve@example.com');
  const eve = svc.with((await svc.signIn('eve@example.com', sent.get('eve@example.com'))).token);
  await assert.rejects(eve.orderHomes(before), refused(403)); assert.equal((await homes(eve))[0], before[1]);
});

test('only an admin adds a picture, everyone signed in sees it, and nobody else can', async () => {
  const db = memoryD1(), svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db})), pic = '/9j/' + 'A'.repeat(4000);
  await svc.askCode(OWNER); const {token} = await svc.signIn(OWNER, sent.get(OWNER)), boss = svc.with(token);
  db.raw.exec('DROP TABLE photos'); // the database made before there were pictures
  await boss.importAll([], people); assert.deepEqual(await boss.photos(), {rows: [], last: 0});
  await boss.setPhoto('Cy Sample', pic); await boss.setPhoto('Ada Sample', pic);
  await boss.invite('eve@example.com', 'Ada Sample', false); await svc.askCode('eve@example.com');
  const eve = svc.with((await svc.signIn('eve@example.com', sent.get('eve@example.com'))).token);
  assert.deepEqual(await eve.photos(), {rows: [['Cy Sample', pic], ['Ada Sample', pic]], last: 2});
  await assert.rejects(eve.setPhoto('Ada Sample', pic), refused(403)); await assert.rejects(svc.with('A'.repeat(43)).photos(), refused(401));
  await assert.rejects(boss.setPhoto('Nobody', pic), refused(404)); await assert.rejects(boss.setPhoto('Cy Sample', 'PHN2Zz4='), refused(400)); await assert.rejects(boss.setPhoto('Cy Sample', '/9j/' + 'A'.repeat(200000)), refused(413));
  await boss.setPhoto('Cy Sample', ''); assert.deepEqual(await eve.photos(2), {rows: [['Cy Sample', '']], last: 3});
  await boss.savePerson({name: 'Zoe Sample', group: 'Ada and Ben', child: true}); await boss.setPhoto('Zoe Sample', pic); await boss.removePerson('Zoe Sample');
  assert.deepEqual((await eve.photos(3)).rows, [['Zoe Sample', '']]);
});

test('the locked copy for the six words is swapped whole, by an admin only', async () => {
  const db = memoryD1(), svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db})), text = n => '{"format":"FAT-Family-v1","x":"' + String(n).repeat(1900000) + '"}', key = c => c.repeat(32);
  assert.deepEqual(await svc.locked(), {id: '', parts: 0});
  await svc.askCode(OWNER); const {token} = await svc.signIn(OWNER, sent.get(OWNER)), boss = svc.with(token);
  await boss.importAll([], people); await boss.putLocked(text(1), key('a')); assert.equal(await svc.lockedText(await svc.locked()), text(1));
  // Half a new copy changes nothing.
  await assert.rejects(accountService(at, async (url, o) => { if (o.body && JSON.parse(o.body).part === 1) throw Error('gone'); return worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: db}); }).with(token).putLocked(text(2), key('b')));
  assert.equal((await svc.locked()).id, key('a'));
  await boss.putLocked(text(3), key('c')); assert.equal(await svc.lockedText(await svc.locked()), text(3)); assert.equal(db.raw.prepare('SELECT COUNT(DISTINCT id) AS n FROM locked').get().n, 1);
  await assert.rejects(boss.putLocked('{"testimonies":[]}', key('d')), refused(400));
  await boss.invite('eve@example.com', 'Ada Sample', false); await svc.askCode('eve@example.com');
  await assert.rejects(svc.with((await svc.signIn('eve@example.com', sent.get('eve@example.com'))).token).putLocked(text(4), key('e')), refused(403));
});

test('a testimony removed while a phone is still downloading does not stay on it', async () => {
  const pages = [{rows: [{id: 'a', ver: 1, record: rec(1, 'Ada Sample')}, {id: id(2), ver: 2, record: rec(2, 'Ada Sample')}], more: true}, {rows: [{id: id(2), ver: 3, record: null}], more: false}];
  const news = await accountService(at, async () => Response.json(pages.shift())).with('x').news();
  assert.deepEqual([news.changed.length, news.gone, news.last], [1, [id(2)], 3]);
});

test('when the code service refuses, the answer gives its number and nothing else', async () => {
  const usual = globalThis.fetch; globalThis.fetch = async () => Response.json({errorCode: 'E061301', errorDescription: 'not for owner@example.com'}, {status: 400});
  try { const svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: memoryD1()})); for (let i = 0; i < 7; i++) await assert.rejects(svc.askCode(OWNER), err => err.status === 502 && /\(400 E061301\)$/.test(err.message) && !err.message.includes('@')); }
  finally { globalThis.fetch = usual; }
});

test('a project whose region has no address of its own is asked for at the main one', async () => {
  const usual = globalThis.fetch, hosts = []; globalThis.fetch = async url => { hosts.push(new URL(url).host); return url.includes('usw2') ? new Response('error code: 1016', {status: 530}) : Response.json({maskedEmail: 'x'}); };
  try { const svc = accountService(at, (url, o) => worker.fetch(new Request(url, {method: o.method, headers: o.headers, body: o.body}), {...env, DB: memoryD1(), DESCOPE_PROJECT_ID: 'Pusw2' + 'a'.repeat(27)})); await svc.askCode(OWNER); assert.deepEqual(hosts, ['api.usw2.descope.com', 'api.descope.com']); }
  finally { globalThis.fetch = usual; }
});
