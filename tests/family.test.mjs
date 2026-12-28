import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext, runInContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {lockedProblems, problems, FAMILY_FILE} from '../scripts/check-private.mjs';
import {sitePage} from '../scripts/build.mjs';

const script = readFileSync('index.html', 'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const words = readFileSync('words/simple-words.txt', 'utf8').trim().split('\n');
const context = createContext({crypto: webcrypto, TextEncoder, TextDecoder, URL, Date, Intl, btoa, atob});
runInContext(script.slice(script.indexOf('const CATEGORIES='), script.indexOf('async function save(')) + '\nglobalThis.f={clean,pickWords,tidyPhrase,phraseProblem,sealFamily,openFamily,seal,derive,openEnvelope,cleanPeople,peopleIn};', context);
const {clean, pickWords, tidyPhrase, phraseProblem, sealFamily, openFamily, seal, derive, openEnvelope, cleanPeople, peopleIn} = context.f;
const record = clean({id: 'FAT-SAMPLE-9', title: 'Fictional title', author: 'Fictional Person', originalText: 'Fictional words, kept exactly.\nSecond line.', eventDate: '2020-01', submittedDate: '2020', category: 'Family', sourceUrl: 'https://mail.example.com/x', sourceMessageIds: ['fictional-id'], media: []});
const phrase = pickWords(words);
const locked = await sealFamily([record], phrase, words);

test('the word list is large, simple and has no repeats', () => {
  assert.ok(words.length > 2500 && new Set(words).size === words.length);
  assert.ok(words.every(w => /^[a-z]{3,6}$/.test(w)));
});
test('the page makes a new six-word phrase each time', () => {
  const made = new Set(Array.from({length: 200}, () => pickWords(words)));
  assert.equal(made.size, 200);
  for (const p of made) assert.equal(phraseProblem(p, words), '');
  assert.throws(() => pickWords(['only', 'a', 'few']), /word list/);
});
test('a short or home-made phrase cannot lock the family file', async () => {
  for (const bad of ['', 'family', 'one two three', 'god is good all the time', phrase + ' extra', '1234567890123']) await assert.rejects(sealFamily([record], bad, words));
});
test('the phrase opens it with capitals and extra spaces, and nothing else does', async () => {
  const {items: [got]} = await openFamily(locked, '  ' + phrase.toUpperCase().split(' ').join('   ') + ' ');
  assert.equal(got.originalText, record.originalText);
  assert.equal(got.eventDate, '2020-01');
  await assert.rejects(openFamily(locked, pickWords(words)));
  await assert.rejects(openFamily(locked, phrase.split(' ').reverse().join(' ')));
});
test('mailbox links and message numbers are left out of the family file', async () => {
  const {items: [got]} = await openFamily(locked, phrase);
  assert.equal(got.sourceUrl, '');
  assert.equal(got.sourceMessageIds.length, 0);
});
test('the locked file shows nothing, and each one has its own salt', async () => {
  for (const secret of ['Fictional', 'FAT-SAMPLE', '2020', ...phrase.split(' ')]) assert.ok(!JSON.stringify(Object.keys(JSON.parse(locked))).includes(secret));
  assert.deepEqual(lockedProblems(locked), []);
  const other = JSON.parse(await sealFamily([record], phrase, words));
  assert.notEqual(other.salt, JSON.parse(locked).salt);
  assert.equal(other.ciphertext.length, JSON.parse(locked).ciphertext.length);
});
test('anything readable, weaker or altered is refused in place of the locked file', async () => {
  const e = JSON.parse(locked);
  const bad = [JSON.stringify({format: 'FAT-Archive-v1', testimonies: [record]}), JSON.stringify({...e, title: 'x'}), JSON.stringify({...e, iterations: 1000}), JSON.stringify({...e, salt: ''}),
    JSON.stringify({...e, ciphertext: Buffer.from('Fictional words '.repeat(4097)).toString('base64')}), 'hello', locked.replace('{', '{"format":"note",')];
  const s = webcrypto.getRandomValues(new Uint8Array(16));
  bad.push(await seal({testimonies: [record]}, await derive('own passphrase here', s), s));
  for (const text of bad) { assert.ok(lockedProblems(text).length, text.slice(0, 60)); assert.ok(problems(FAMILY_FILE, text).length); }
  assert.ok(problems('data/family.locked.json', locked).length, 'allowed only in its one place');
  const open = JSON.stringify({format: 'FAT-Archive-v1', testimonies: [record]});
  for (const path of ['shared/family.txt', 'shared/family.locked.json.bak', 'docs/records.md', 'data/x.js', 'data/voice.opus']) assert.ok(problems(path, open).length, path);
  assert.ok(problems('data/x.json', JSON.stringify({inside: open})).length);
});
test('the published page carries the locked file as data, never as code', () => {
  const page = sitePage({family: locked});
  assert.match(page, /<script type="application\/json" id="familyFile">/);
  assert.doesNotMatch(sitePage({family: ''}), /id="familyFile">/);
  assert.throws(() => sitePage({family: '{"testimonies":[]}'}), /not safely locked/);
  assert.throws(() => sitePage({words: 'good\n</script>\n'}), /word list/);
});
test('archives and backups made before the stronger lock still open', async () => {
  const s = webcrypto.getRandomValues(new Uint8Array(16));
  const old = await seal({testimonies: [record]}, await derive('own passphrase here', s, 310000), s, 310000);
  assert.equal(JSON.parse(old).iterations, 310000);
  assert.equal((await openEnvelope(old, 'own passphrase here')).items.length, 1);
});

const rec = (id, author) => clean({...record, id, author});
const list = [{name: 'Ada Sample', also: 'Ada Example', group: 'Sisters', aka: ['Ada Example', 'A. Sample'], with: ['J1']}, {name: 'Ben Sample', group: 'Brothers', aka: [], with: ['J1', 'NOT-THERE']}, {name: 'Nobody Yet', group: 'Brothers'}];
test('spellings of one person are joined, and nobody is left out', () => {
  const items = [rec('1', 'Ada Sample'), rec('2', 'Ada Example'), rec('3', 'Ben Sample'), rec('4', 'Cy Unlisted'), rec('J1', 'Several people')];
  const people = peopleIn(items, cleanPeople(list));
  assert.deepEqual(Array.from(people, p => p.name + ' ' + p.count), ['Ada Sample 3', 'Ben Sample 2', 'Cy Unlisted 1', 'Several people 1']);
  assert.ok(items.every(x => people.some(p => p.mine(x))));
  assert.equal(items[1].author, 'Ada Example', 'the name as written stays');
});
test('a file with no people list still gives one entry for each name', () => {
  const people = peopleIn([rec('1', 'Ben Sample'), rec('2', 'Ada Sample'), rec('3', 'Ben Sample')], []);
  assert.deepEqual(Array.from(people, p => p.name + ' ' + p.count + p.group), ['Ada Sample 1', 'Ben Sample 2']);
});
test('the people list travels inside the lock and a damaged one is harmless', async () => {
  const file = await sealFamily([record], phrase, words, cleanPeople(list));
  assert.deepEqual(lockedProblems(file), []);
  assert.ok(!file.includes('Ada Sample'));
  assert.equal((await openFamily(file, phrase)).people[0].aka[1], 'A. Sample');
  assert.equal((await openFamily(locked, phrase)).people.length, 0);
  for (const odd of [undefined, 'x', {}, [null, 4, {name: ''}, {name: 7}]]) assert.equal(cleanPeople(odd).length, 0);
  assert.ok(problems('docs/people.md', JSON.stringify({people: list})).length);
});
