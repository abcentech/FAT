import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lockedProblems, problems, FAMILY_FILE} from '../scripts/check-private.mjs';
import * as core from '../src/core.mjs';
const {clean, cleanPeople, pickWords, phraseProblem, sealFamily, openFamily, sealBackup, openBackup, readPickedFile, deriveKey, random} = core;

const words = readFileSync('words/simple-words.txt', 'utf8').trim().split('\n');
const record = clean({id: 'FAT-SAMPLE-9', title: 'Fictional title', author: 'Fictional Person', originalText: 'Fictional words, kept exactly.\nSecond line.', eventDate: '2020-01', submittedDate: '2020', category: 'Family', sourceUrl: 'https://mail.example.com/x', sourceMessageIds: ['fictional-id'], media: []});
const people = cleanPeople([{name: 'Ada Sample', group: 'Sisters', aka: ['A. Sample']}]);
const phrase = pickWords(words), locked = await sealFamily([record], phrase, words, people);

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
  const got = await openFamily(locked, '  ' + phrase.toUpperCase().split(' ').join('   ') + ' ');
  assert.equal(got.records[0].originalText, record.originalText);
  assert.equal(got.records[0].eventDate, '2020-01');
  assert.equal(got.people[0].aka[0], 'A. Sample');
  assert.equal(got.records[0].sourceUrl, '', 'mailbox links are left out');
  assert.equal(got.records[0].sourceMessageIds.length, 0);
  await assert.rejects(openFamily(locked, pickWords(words)), core.wrongSecret);
  await assert.rejects(openFamily(locked, phrase.split(' ').reverse().join(' ')), core.wrongSecret);
});
test('the locked file shows nothing, and each one has its own salt', async () => {
  assert.deepEqual(lockedProblems(locked), []);
  assert.deepEqual(Object.keys(JSON.parse(locked)), ['format', 'algorithm', 'iterations', 'salt', 'iv', 'ciphertext']);
  assert.ok(!Buffer.from(JSON.parse(locked).ciphertext, 'base64').includes('Sample'));
  const other = JSON.parse(await sealFamily([record], phrase, words));
  assert.notEqual(other.salt, JSON.parse(locked).salt);
  assert.equal(other.ciphertext.length, JSON.parse(locked).ciphertext.length);
});
test('anything readable, weaker or altered is refused in place of the locked file', async () => {
  const e = JSON.parse(locked), salt = random(16);
  const bad = [JSON.stringify({format: 'FAT-Archive-v1', testimonies: [record]}), JSON.stringify({...e, title: 'x'}), JSON.stringify({...e, iterations: 1000}), JSON.stringify({...e, salt: ''}),
    JSON.stringify({...e, ciphertext: Buffer.from('Fictional words '.repeat(4097)).toString('base64')}), 'hello', locked.replace('{', '{"format":"note",'),
    await sealBackup([record], [], await deriveKey('own passphrase here', salt, core.OWN_ROUNDS), salt, core.OWN_ROUNDS)];
  for (const text of bad) { assert.ok(lockedProblems(text).length, text.slice(0, 60)); assert.ok(problems(FAMILY_FILE, text).length); }
  assert.ok(problems('data/family.locked.json', locked).length, 'allowed only in its one place');
  const open = JSON.stringify({format: 'FAT-Archive-v1', testimonies: [record]});
  for (const path of ['shared/family.txt', 'shared/family.locked.json.bak', 'docs/records.md', 'data/x.js', 'data/voice.opus', 'src/family.mjs']) assert.ok(problems(path, open).length, path);
  assert.ok(problems('data/x.json', JSON.stringify({inside: open})).length);
  assert.ok(problems('docs/people.md', JSON.stringify({people})).length);
});
test('backups open, those made before the stronger lock too', async () => {
  for (const rounds of [core.OWN_ROUNDS, core.OLD_ROUNDS]) {
    const salt = random(16), file = await sealBackup([record], people, await deriveKey('own passphrase here', salt, rounds), salt, rounds);
    assert.ok(!file.includes('Fictional'));
    const got = await openBackup(file, 'own passphrase here');
    assert.deepEqual([got.records.length, got.people.length, got.iterations], [1, 1, rounds]);
    assert.equal((await readPickedFile(file, async () => 'own passphrase here')).records[0].originalText, record.originalText);
    await assert.rejects(readPickedFile(file, async () => 'not the passphrase'), /does not open/);
    assert.equal(await readPickedFile(file, async () => null), null);
  }
  await assert.rejects(readPickedFile(locked), /locked family file/);
});
